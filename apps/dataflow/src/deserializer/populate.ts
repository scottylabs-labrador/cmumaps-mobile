import { alias, building, eatery, edge, floor, node, poi, printer, room } from "@cmumaps/db/schema";
import { buildEateryRows } from "./eateries.ts";
import { buildPrinterRows } from "./printers.ts";
import {
  readRefreshConfig,
  refillThenRefresh,
  requestMapAndEateryCacheRebuild,
} from "../utils/refresh.ts";
import type { FloorplanFiles } from "./s3.ts";
import { syncMap } from "./sync.ts";
import type { RoomFile } from "../schemas/map.ts";
import { postSlackFailure } from "../utils/slack.ts";

const CHUNK_SIZE = 5000;
const OUTSIDE = "outside";

export interface Rows {
  buildings: (typeof building.$inferInsert)[];
  floors: (typeof floor.$inferInsert)[];
  rooms: (typeof room.$inferInsert)[];
  aliases: (typeof alias.$inferInsert)[];
  nodes: (typeof node.$inferInsert)[];
  edges: (typeof edge.$inferInsert)[];
  printers: (typeof printer.$inferInsert)[];
  eateries?: (typeof eatery.$inferInsert)[];
}

export interface ImportRows extends Rows {
  omittedEateries: string[];
}
function aliasesFor(buildingCode: string, roomName: string, roomFile: RoomFile): Rows["aliases"] {
  const names = roomFile.aliases ?? [];
  const display = roomFile.displayAlias;
  if (display === undefined) {
    if (names.length > 0) {
      throw new Error(`Room ${buildingCode} / ${roomName} has aliases but no displayAlias`);
    }
    return [];
  }

  return [...new Set([...names, display])]
    .filter((name) => name.length > 0)
    .map((name) => ({
      alias: name,
      buildingCode,
      roomName,
      isDisplayAlias: name === display,
    }));
}

export function buildRows(files: FloorplanFiles): ImportRows {
  const buildings: Rows["buildings"] = [];
  for (const [buildingCode, entry] of Object.entries(files.buildings)) {
    buildings.push({
      buildingCode,
      name: entry.name,
      osmId: entry.osmId,
      labelLatitude: entry.labelPosition.latitude,
      labelLongitude: entry.labelPosition.longitude,
      shape: entry.shapes,
      hitbox: entry.hitbox,
      defaultOrdinal: entry.defaultOrdinal ?? null,
    });
  }

  const floors: Rows["floors"] = [];
  for (const [buildingCode, levels] of Object.entries(files.placements)) {
    if (buildingCode === OUTSIDE) {
      continue;
    }
    const entry = files.buildings[buildingCode];
    if (!entry) {
      throw new Error(`Placements refer to missing building ${buildingCode}`);
    }
    for (const [floorLevel, placement] of Object.entries(levels)) {
      floors.push({
        buildingCode,
        floorLevel,
        isDefault: floorLevel === entry.defaultFloor,
        centerX: placement.localCenter.x,
        centerY: placement.localCenter.y,
        centerLatitude: placement.geoCenter.latitude,
        centerLongitude: placement.geoCenter.longitude,
        scale: placement.scale,
        angle: placement.angle,
      });
    }
  }

  const floorKeys = new Set(
    floors.map(({ buildingCode, floorLevel }) => JSON.stringify([buildingCode, floorLevel])),
  );
  const hasFloor = (buildingCode: string, floorLevel: string) =>
    floorKeys.has(JSON.stringify([buildingCode, floorLevel]));
  const rooms: Rows["rooms"] = [];
  const aliases: Rows["aliases"] = [];
  for (const [buildingCode, levels] of Object.entries(files.floorplans)) {
    if (buildingCode === OUTSIDE || Object.keys(levels).length === 0) {
      continue;
    }
    const seen = new Set<string>();
    for (const [floorLevel, level] of Object.entries(levels)) {
      for (const [name, roomFile] of Object.entries(level)) {
        if (!hasFloor(buildingCode, floorLevel)) {
          throw new Error(`Room ${buildingCode} / ${name} refers to missing Floor ${floorLevel}`);
        }
        if (seen.has(name)) throw new Error(`Duplicate Room ${buildingCode} / ${name}`);
        seen.add(name);
        rooms.push({
          name,
          type: roomFile.type,
          labelLatitude: roomFile.labelPosition.latitude,
          labelLongitude: roomFile.labelPosition.longitude,
          polygon: roomFile.coordinates,
          buildingCode,
          floorLevel,
        });
        aliases.push(...aliasesFor(buildingCode, name, roomFile));
      }
    }
  }

  const nodes: Rows["nodes"] = [];
  const edges: Rows["edges"] = [];
  for (const [nodeId, entry] of Object.entries(files.graph)) {
    const { buildingCode, level: floorLevel } = entry.floor;
    const outside = buildingCode === OUTSIDE;
    const roomName = entry.roomName ?? null;
    if (nodeId !== entry.id) throw new Error(`Node key ${nodeId} does not match id ${entry.id}`);
    if (!outside && !hasFloor(buildingCode, floorLevel)) {
      throw new Error(`Node ${nodeId} refers to missing Floor ${buildingCode} ${floorLevel}`);
    }
    if (
      roomName !== null &&
      (outside || !Object.hasOwn(files.floorplans[buildingCode]?.[floorLevel] ?? {}, roomName))
    ) {
      throw new Error(
        `Node ${nodeId} refers to missing Room ${buildingCode} ${floorLevel} / ${roomName}`,
      );
    }
    nodes.push({
      nodeId,
      latitude: entry.coordinate.latitude,
      longitude: entry.coordinate.longitude,
      buildingCode: outside ? null : buildingCode,
      floorLevel: outside ? null : floorLevel,
      roomName,
    });

    for (const outNodeId of Object.keys(entry.neighbors)) {
      if (!Object.hasOwn(files.graph, outNodeId)) {
        throw new Error(`Edge ${nodeId} -> ${outNodeId} refers to a missing Node`);
      }
      edges.push({ inNodeId: nodeId, outNodeId });
    }
  }

  const printers = buildPrinterRows(files.printers, { buildings, floors, rooms });
  const dining = files.eateries && buildEateryRows(files.eateries, rooms, files.eateryTargets);
  return {
    buildings,
    floors,
    rooms,
    aliases,
    nodes,
    edges,
    printers,
    ...(dining && { eateries: dining.rows }),
    omittedEateries: dining?.omitted ?? [],
  };
}

async function insertChunks<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>): Promise<void> {
  for (let index = 0; index < rows.length; index += CHUNK_SIZE) {
    const chunk = rows.slice(index, index + CHUNK_SIZE);
    if (chunk.length === 0) {
      continue;
    }
    await insert(chunk);
  }
}

export async function rebuildMap(
  db: typeof import("@cmumaps/db/client").db,
  rows: Rows,
): Promise<void> {
  await db.transaction(async (tx) => {
    // Delete dependents first. Ordinary reads can still see the previous committed map.
    await tx.delete(edge);
    await tx.delete(node);
    await tx.delete(alias);
    await tx.delete(poi);
    await tx.delete(printer);
    await tx.delete(eatery);
    await tx.delete(room);
    await tx.delete(floor);
    await tx.delete(building);
    await insertChunks(rows.buildings, (chunk) => tx.insert(building).values(chunk));
    await insertChunks(rows.floors, (chunk) => tx.insert(floor).values(chunk));
    await insertChunks(rows.rooms, (chunk) => tx.insert(room).values(chunk));
    await insertChunks(rows.aliases, (chunk) => tx.insert(alias).values(chunk));
    await insertChunks(rows.nodes, (chunk) => tx.insert(node).values(chunk));
    await insertChunks(rows.edges, (chunk) => tx.insert(edge).values(chunk));
    await insertChunks(rows.printers, (chunk) => tx.insert(printer).values(chunk));
    await insertChunks(rows.eateries ?? [], (chunk) => tx.insert(eatery).values(chunk));
  });
}

async function main() {
  const { db } = await import("@cmumaps/db/client");
  try {
    const useLocal = process.argv.includes("--local");
    const fullRebuild = process.argv.includes("--full-rebuild");
    const refresh = readRefreshConfig(process.argv.includes("--require-refresh"));
    const { readS3Env } = await import("../utils/s3.ts");
    const { loadFloorplans, loadFloorplansFromDir } = await import("./s3.ts");
    const files = useLocal ? await loadFloorplansFromDir() : await loadFloorplans(readS3Env());
    if (useLocal) {
      console.log("Loading floorplans from local data/");
    }
    const rows = buildRows(files);
    await refillThenRefresh(
      async () => {
        if (fullRebuild) await rebuildMap(db, rows);
        else await syncMap(db, rows);
        console.log(
          `Populated ${rows.buildings.length} buildings, ${rows.floors.length} floors, ${rows.rooms.length} rooms, ${rows.aliases.length} aliases, ${rows.nodes.length} nodes, ${rows.edges.length} edges, ${rows.printers.length} printers${rows.eateries ? `, ${rows.eateries.length} eateries` : ""}`,
        );
      },
      refresh && (() => requestMapAndEateryCacheRebuild(refresh)),
    );
    if (refresh) console.log("Server map and Eatery caches rebuilt");
    if (rows.omittedEateries.length) {
      for (const omission of rows.omittedEateries) console.error(`Omitted ${omission}`);
      throw new Error(`Map committed, but ${rows.omittedEateries.length} eateries were omitted`);
    }
  } finally {
    // A cron run has to exit. The Postgres pool would otherwise keep the process open.
    await db.$client.end();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    await postSlackFailure("@cmumaps/deserializer", 1, error);
    throw error;
  }
}
