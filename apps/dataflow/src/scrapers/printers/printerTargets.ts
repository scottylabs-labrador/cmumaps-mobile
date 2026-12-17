import type { PrinterListing } from "../../schemas/printers.ts";

export interface PrinterMap {
  buildings: { buildingCode: string; name: string }[];
  floors: { buildingCode: string; floorLevel: string }[];
  rooms: {
    buildingCode: string;
    floorLevel: string;
    roomId: string;
    name: string;
    aliases: string[];
  }[];
}

const buildingOverrides = new Map([
  ["Gates-Hillman", "GHC"],
  ["Tepper Quad", "TEP"],
]);

const destinationOverrides = new Map([
  // CMU Housing's apartments 101-105 street-level plan shows the lounge below the
  // apartments' entry level. The map places those apartments in MMC and the study spaces on A.
  ["Margaret Morrison Plaza (MMP), Intersection Lounge", { buildingCode: "MMC", floorLevel: "A" }],
]);

const normalize = (text: string) => text.trim().toLowerCase();

export function resolvePrinterTargets(listings: PrinterListing[], map: PrinterMap) {
  return listings.map((listing) => {
    const { sourceBuilding, destination } = listing;
    const targetOverride = destinationOverrides.get(`${sourceBuilding}, ${destination}`);
    const override = targetOverride?.buildingCode ?? buildingOverrides.get(sourceBuilding);
    const buildings = map.buildings.filter((building) =>
      override
        ? building.buildingCode === override
        : normalize(building.name) === normalize(sourceBuilding),
    );
    const [building] = buildings;
    if (!building || buildings.length !== 1) {
      throw new Error(`Expected one map building for ${sourceBuilding}, ${destination}`);
    }
    const { buildingCode } = building;
    const advertisedFloor =
      targetOverride?.floorLevel ??
      /\bFloor\s+([A-Z0-9-]+)\b/i.exec(destination)?.[1] ??
      /\b([A-Z])[- ]Level\b/i.exec(destination)?.[1];
    const floorLevel =
      map.floors.find(
        (floor) =>
          floor.buildingCode === buildingCode &&
          normalize(floor.floorLevel) === advertisedFloor?.toLowerCase(),
      )?.floorLevel ?? null;
    const roomHint =
      buildingCode === "BH" && destination === "Floor 1, 140 Corridor"
        ? "140"
        : destination
            .replace(/\bFloor\s+[A-Z0-9-]+\b|\b[A-Z][- ]Level\b/gi, "")
            .replace(/^[\s,]+|[\s,]+$/g, "");
    const rooms = roomHint
      ? map.rooms.filter(
          (room) =>
            room.buildingCode === buildingCode &&
            (advertisedFloor === undefined || room.floorLevel === floorLevel) &&
            map.floors.some(
              (floor) =>
                floor.buildingCode === buildingCode && floor.floorLevel === room.floorLevel,
            ) &&
            [room.name, ...room.aliases].some((name) => normalize(name) === normalize(roomHint)),
        )
      : [];
    if (rooms.length > 1) {
      throw new Error(`Ambiguous room ${roomHint} for printer ${sourceBuilding}, ${destination}`);
    }
    const [match] = rooms;
    return {
      ...listing,
      buildingCode,
      floorLevel: match?.floorLevel ?? floorLevel,
      roomName: match?.name ?? null,
    };
  });
}
