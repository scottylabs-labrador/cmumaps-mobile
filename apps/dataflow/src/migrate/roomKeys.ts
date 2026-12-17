import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Freeze the legacy file shape here so the migration remains usable after the application cutover.
const coordinateSchema = z.strictObject({ latitude: z.number(), longitude: z.number() });
const floorSchema = z.strictObject({ buildingCode: z.string(), level: z.string() });
const roomSchema = z.strictObject({
  aliases: z.array(z.string()).nullish(),
  coordinates: z.array(z.array(coordinateSchema)),
  labelPosition: coordinateSchema,
  type: z.string(),
});
const legacyRoomSchema = roomSchema.extend({
  floor: floorSchema,
  id: z.string(),
  name: z.string(),
});
const nodeSchema = z.strictObject({
  coordinate: coordinateSchema,
  floor: floorSchema,
  id: z.string(),
  neighbors: z.record(
    z.string(),
    z.strictObject({
      dist: z.number(),
      toFloorInfo: z.record(z.string(), z.unknown()).nullish(),
    }),
  ),
  pos: z.strictObject({ x: z.number(), y: z.number() }).nullish(),
});
const legacyNodeSchema = nodeSchema.extend({ roomId: z.string().nullish() });

type Floorplans<Room> = Record<string, Record<string, Record<string, Room>>>;
type LegacyRoom = z.infer<typeof legacyRoomSchema>;
type Room = z.infer<typeof roomSchema>;
type LegacyGraph = Record<string, z.infer<typeof legacyNodeSchema>>;
type Graph = Record<string, z.infer<typeof nodeSchema> & { roomName: string | null }>;

function parseLegacyFiles(floorplans: Uint8Array, graph: Uint8Array) {
  const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));
  return {
    floorplans: z
      .record(z.string(), z.record(z.string(), z.record(z.string(), legacyRoomSchema)))
      .parse(decode(floorplans)),
    graph: z.record(z.string(), legacyNodeSchema).parse(decode(graph)),
  };
}

interface RoomSource {
  id: string;
  type: string;
  nodes: number;
}

interface Report {
  roomsBefore: number;
  roomsAfter: number;
  nodesBefore: number;
  nodesAfter: number;
  edgesBefore: number;
  edgesAfter: number;
  unnamedRoomsDropped: number;
  nodesDeleted: number;
  roomReferencesCleared: number;
  edgesDeleted: number;
  duplicateGroupsMerged: number;
  duplicateRoomsMerged: number;
  typeConflicts: {
    buildingCode: string;
    level: string;
    roomName: string;
    kept: RoomSource;
    merged: RoomSource[];
  }[];
  renames: { buildingCode: string; level: string; from: string; to: string }[];
}

function renamedRoomName(buildingCode: string, level: string, name: string): string {
  return buildingCode === "GQ3" && name === "CK01" && (level === "A" || level === "3")
    ? `${level}${name}`
    : name;
}

function removableNodes(graph: LegacyGraph, unnamedRoomIds: ReadonlySet<string>): Set<string> {
  const adjacent = new Map<string, Set<string>>();
  for (const [id, node] of Object.entries(graph)) {
    if (node.roomId != null && unnamedRoomIds.has(node.roomId)) adjacent.set(id, new Set());
  }
  // Count incoming and outgoing connections together. A self-loop cannot link two nodes.
  for (const [from, node] of Object.entries(graph)) {
    for (const to of Object.keys(node.neighbors)) {
      if (from === to) continue;
      adjacent.get(from)?.add(to);
      adjacent.get(to)?.add(from);
    }
  }
  // Removing a node with at most one remaining neighbor cannot break a path between
  // remaining nodes, even for directed edges. Removing a leaf can expose another leaf.
  const queue = [...adjacent].filter(([, neighbors]) => neighbors.size <= 1).map(([id]) => id);
  const deleted = new Set(queue);
  for (const id of queue) {
    for (const to of adjacent.get(id) ?? []) {
      const neighbors = adjacent.get(to);
      if (neighbors?.delete(id) && neighbors.size <= 1 && !deleted.has(to)) {
        deleted.add(to);
        queue.push(to);
      }
    }
  }
  return deleted;
}

function validateOutput(floorplans: Floorplans<Room>, graph: Graph): void {
  for (const [id, node] of Object.entries(graph)) {
    const { buildingCode, level } = node.floor;
    if (node.roomName !== null) {
      const rooms = floorplans[buildingCode]?.[level];
      if (!rooms || !Object.hasOwn(rooms, node.roomName)) {
        throw new Error(
          `Node ${id} references missing room ${buildingCode}/${level}/${node.roomName}`,
        );
      }
    }
    for (const to of Object.keys(node.neighbors)) {
      if (!Object.hasOwn(graph, to)) throw new Error(`Edge ${id} -> ${to} references missing node`);
    }
  }
}

/** Converts legacy JSON bytes from disk or object storage without writing or mutating the inputs. */
export function migrateRoomKeys(floorplanBytes: Uint8Array, graphBytes: Uint8Array) {
  const legacy = parseLegacyFiles(floorplanBytes, graphBytes);
  const roomsById = new Map<string, LegacyRoom>();
  const unnamedRoomIds = new Set<string>();
  const nodeCounts = new Map<string, number>();
  const newNames = new Map<string, string>();
  const report: Report = {
    roomsBefore: 0,
    roomsAfter: 0,
    nodesBefore: Object.keys(legacy.graph).length,
    nodesAfter: 0,
    edgesBefore: 0,
    edgesAfter: 0,
    unnamedRoomsDropped: 0,
    nodesDeleted: 0,
    roomReferencesCleared: 0,
    edgesDeleted: 0,
    duplicateGroupsMerged: 0,
    duplicateRoomsMerged: 0,
    typeConflicts: [],
    renames: [],
  };

  for (const [buildingCode, floors] of Object.entries(legacy.floorplans)) {
    for (const [level, rooms] of Object.entries(floors)) {
      for (const [id, room] of Object.entries(rooms)) {
        if (id !== room.id || roomsById.has(id))
          throw new Error(`Invalid or duplicate room ID ${id}`);
        if (buildingCode !== room.floor.buildingCode || level !== room.floor.level) {
          throw new Error(`Room ${id} does not match its floor ${buildingCode}/${level}`);
        }
        roomsById.set(id, room);
        if (room.name === "") unnamedRoomIds.add(id);
      }
    }
  }
  report.roomsBefore = roomsById.size;
  report.unnamedRoomsDropped = unnamedRoomIds.size;

  for (const [id, node] of Object.entries(legacy.graph)) {
    if (id !== node.id) throw new Error(`Graph key ${id} does not match node ID ${node.id}`);
    if (node.roomId != null) {
      const room = roomsById.get(node.roomId);
      if (!room) throw new Error(`Node ${id} references missing room ID ${node.roomId}`);
      if (
        node.floor.buildingCode !== room.floor.buildingCode ||
        node.floor.level !== room.floor.level
      ) {
        throw new Error(`Node ${id} and room ${node.roomId} are on different floors`);
      }
      nodeCounts.set(node.roomId, (nodeCounts.get(node.roomId) ?? 0) + 1);
    }
    for (const to of Object.keys(node.neighbors)) {
      if (!Object.hasOwn(legacy.graph, to))
        throw new Error(`Edge ${id} -> ${to} references missing node`);
      report.edgesBefore++;
    }
  }

  const describe = (room: LegacyRoom): RoomSource => ({
    id: room.id,
    type: room.type,
    nodes: nodeCounts.get(room.id) ?? 0,
  });
  const floorplans: Floorplans<Room> = Object.fromEntries(
    Object.entries(legacy.floorplans).map(([buildingCode, floors]) => {
      const levelsByName = new Map<string, string>();
      return [
        buildingCode,
        Object.fromEntries(
          Object.entries(floors).map(([level, rooms]) => {
            const groups = new Map<string, LegacyRoom[]>();
            for (const room of Object.values(rooms)) {
              if (unnamedRoomIds.has(room.id)) continue;
              const name = renamedRoomName(buildingCode, level, room.name);
              const otherLevel = levelsByName.get(name);
              if (otherLevel !== undefined && otherLevel !== level) {
                throw new Error(
                  `Room ${buildingCode}/${name} appears on levels ${otherLevel} and ${level}`,
                );
              }
              levelsByName.set(name, level);
              if (name !== room.name)
                report.renames.push({ buildingCode, level, from: room.name, to: name });
              newNames.set(room.id, name);
              const group = groups.get(name);
              if (group === undefined) groups.set(name, [room]);
              else {
                if (group[0]?.name !== room.name) {
                  throw new Error(
                    `Rename collides with existing room ${buildingCode}/${level}/${name}`,
                  );
                }
                group.push(room);
              }
            }
            return [
              level,
              Object.fromEntries(
                [...groups].map(([name, rooms]) => {
                  const [kept, ...merged] = rooms.sort(
                    (a, b) =>
                      (nodeCounts.get(b.id) ?? 0) - (nodeCounts.get(a.id) ?? 0) ||
                      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
                  );
                  if (!kept)
                    throw new Error(`Empty merge group for ${buildingCode}/${level}/${name}`);
                  if (merged.length > 0) {
                    report.duplicateGroupsMerged++;
                    report.duplicateRoomsMerged += merged.length;
                    if (merged.some((room) => room.type !== kept.type)) {
                      report.typeConflicts.push({
                        buildingCode,
                        level,
                        roomName: name,
                        kept: describe(kept),
                        merged: merged.map(describe),
                      });
                    }
                  }
                  report.roomsAfter++;
                  return [
                    name,
                    {
                      aliases: kept.aliases,
                      coordinates: [kept, ...merged].flatMap((room) => room.coordinates),
                      labelPosition: kept.labelPosition,
                      type: kept.type,
                    },
                  ];
                }),
              ),
            ];
          }),
        ),
      ];
    }),
  );

  const deleted = removableNodes(legacy.graph, unnamedRoomIds);
  report.nodesDeleted = deleted.size;
  const graph: Graph = Object.fromEntries(
    Object.entries(legacy.graph).flatMap(([id, { roomId, ...node }]) => {
      if (deleted.has(id)) return [];
      const neighbors = Object.entries(node.neighbors).filter(([to]) => !deleted.has(to));
      report.edgesAfter += neighbors.length;
      report.nodesAfter++;
      let roomName = null;
      if (roomId != null) {
        if (unnamedRoomIds.has(roomId)) report.roomReferencesCleared++;
        else {
          roomName = newNames.get(roomId);
          if (roomName === undefined) throw new Error(`No converted room name for ${roomId}`);
        }
      }
      return [[id, { ...node, neighbors: Object.fromEntries(neighbors), roomName }]];
    }),
  );
  report.edgesDeleted = report.edgesBefore - report.edgesAfter;
  validateOutput(floorplans, graph);
  return { floorplans, graph, report };
}

async function run(directory: string): Promise<void> {
  const floorplanPath = join(directory, "floorplans.json");
  const graphPath = join(directory, "graph.json");
  const [floorplanBytes, graphBytes] = await Promise.all([
    Bun.file(floorplanPath).bytes(),
    Bun.file(graphPath).bytes(),
  ]);
  const result = migrateRoomKeys(floorplanBytes, graphBytes);
  const temporary = await mkdtemp(join(directory, ".room-keys-"));
  const floorplanOutput = join(temporary, "floorplans.json");
  const graphOutput = join(temporary, "graph.json");
  const floorplanBackup = join(temporary, "floorplans.original.json");
  try {
    await writeFile(floorplanOutput, `${JSON.stringify(result.floorplans, null, 2)}\n`);
    await writeFile(graphOutput, `${JSON.stringify(result.graph, null, 2)}\n`);
    await writeFile(floorplanBackup, floorplanBytes);
    await rename(floorplanOutput, floorplanPath);
    try {
      await rename(graphOutput, graphPath);
    } catch (error) {
      await rename(floorplanBackup, floorplanPath);
      throw error;
    }
  } finally {
    await rm(temporary, { force: true, recursive: true });
  }
  console.log(JSON.stringify(result.report, null, 2));
}

if (import.meta.main) {
  const [directory = fileURLToPath(new URL("../../../../data/", import.meta.url)), ...rest] =
    process.argv.slice(2);
  if (rest.length > 0) throw new Error("Usage: bun roomKeys.ts [data-directory]");
  await run(directory);
}
