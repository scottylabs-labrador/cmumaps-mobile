import {
  type Buildings,
  type GeoNodes,
  type PrinterDetails,
  printerTargetId,
} from "@cmumaps/common";
import type { floor, printer } from "@cmumaps/db/schema";
import { formatRoomId } from "../roomId.ts";
import { parseQuery } from "./parse.ts";
import type { Document, FloorPlans } from "./types.ts";

const capabilityTerms = {
  blackAndWhite: ["black and white", "monochrome"],
  color: ["color"],
  tabloid: ["tabloid", "11 x 17"],
  duplex: ["duplex", "double-sided"],
  copyAndScan: ["copy and scan", "copy", "scan"],
} satisfies Record<keyof PrinterDetails["capabilities"], string[]>;

export function printerToDocument(
  row: typeof printer.$inferSelect,
  buildings: Buildings,
  floorplans: FloorPlans,
  floors: ReadonlyMap<
    string,
    Pick<typeof floor.$inferSelect, "centerLatitude" | "centerLongitude">
  >,
  routedRooms: ReadonlySet<string>,
  routedFloors: ReadonlySet<string>,
): { doc: Document; terms: string[] } | null {
  const { buildingCode, floorLevel, roomName, displayText, support } = row;
  const building = buildings[buildingCode];
  if (!building || !floorLevel) return null;
  const floorId = `${buildingCode}-${floorLevel}`;
  const floorData = floors.get(floorId);
  const roomId = roomName === null ? null : formatRoomId(buildingCode, roomName);
  const room = roomId ? floorplans[buildingCode]?.[floorLevel]?.[roomId] : undefined;
  if (!floorData || (roomId && !room)) return null;
  const id = printerTargetId(buildingCode, floorLevel, roomName, building.floors);
  const floorLabel = `${building.name} Floor ${floorLevel}`;
  const labelPosition = room?.labelPosition ?? {
    latitude: floorData.centerLatitude,
    longitude: floorData.centerLongitude,
  };
  const capabilities = {
    blackAndWhite: row.blackAndWhite,
    color: row.color,
    tabloid: row.tabloid,
    duplex: row.duplex,
    copyAndScan: row.copyAndScan,
  };
  const endpoint =
    roomId && routedRooms.has(roomId) ? "room" : routedFloors.has(floorId) ? "floor" : "building";
  const printer: PrinterDetails = {
    id,
    displayText,
    buildingCode,
    floorLevel,
    roomName,
    capabilities,
    support,
    labelPosition,
    waypoint:
      endpoint === "room"
        ? `room:${roomId}`
        : endpoint === "floor"
          ? `floor:${floorId}`
          : `building:${buildingCode}`,
    waypointLabel:
      endpoint === "room" || (endpoint === "floor" && !roomId)
        ? displayText
        : `${displayText} (route to ${endpoint === "floor" ? floorLabel : building.name})`,
  };
  const terms = [
    "printer",
    "printers",
    "printing",
    displayText,
    buildingCode,
    building.name,
    floorLabel,
    `${buildingCode} ${roomName ?? floorLevel}`,
    ...(room?.alias ?? []),
    ...Object.entries(capabilityTerms).flatMap(([key, phrases]) =>
      capabilities[key as keyof typeof capabilities] ? phrases : [],
    ),
  ].flatMap(parseQuery);
  return {
    doc: {
      id,
      nameWithSpace: `${buildingCode} ${roomName ?? floorLevel}`,
      fullNameWithSpace: displayText,
      labelPosition,
      type: "printer",
      floor: { buildingCode, level: floorLevel },
      alias: "Printer",
      numTerms: terms.length,
      printer,
    },
    terms,
  };
}

export function printerRoutingTargets(graph: GeoNodes) {
  const rooms = new Set<string>();
  const floors = new Set<string>();
  for (const node of Object.values(graph)) {
    if (node.roomId) rooms.add(node.roomId);
    if (node.floor) floors.add(`${node.floor.buildingCode}-${node.floor.level}`);
  }
  return { rooms, floors };
}
