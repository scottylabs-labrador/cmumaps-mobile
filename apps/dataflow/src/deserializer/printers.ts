import type { building, floor, printer, room } from "@cmumaps/db/schema";
import type { PrinterSnapshot } from "../scrapers/printers/printerSnapshot.ts";

type Building = Pick<typeof building.$inferSelect, "buildingCode">;
type Floor = Pick<typeof floor.$inferSelect, "buildingCode" | "floorLevel">;
type Room = Pick<typeof room.$inferInsert, "buildingCode" | "floorLevel" | "name" | "roomId">;

export function buildPrinterRows(
  snapshot: PrinterSnapshot,
  { buildings, floors, rooms }: { buildings: Building[]; floors: Floor[]; rooms: Room[] },
): (typeof printer.$inferInsert)[] {
  const labels = new Set<string>();
  return snapshot.map(
    ({ sourceBuilding, destination, buildingCode, floorLevel, roomName, ...data }) => {
      const displayText = `${sourceBuilding}, ${destination}`;
      if (labels.has(displayText)) throw new Error(`Duplicate printer label: ${displayText}`);
      labels.add(displayText);

      if (!buildings.some((entry) => entry.buildingCode === buildingCode)) {
        throw new Error(`Printer ${displayText} refers to unknown building ${buildingCode}`);
      }
      const mappedFloor = floors.some(
        (entry) => entry.buildingCode === buildingCode && entry.floorLevel === floorLevel,
      )
        ? floorLevel
        : null;
      const matches =
        mappedFloor !== null && roomName !== null
          ? rooms.filter(
              (entry) =>
                entry.buildingCode === buildingCode &&
                entry.floorLevel === mappedFloor &&
                entry.name === roomName,
            )
          : [];
      if (matches.length > 1)
        throw new Error(`Ambiguous room ${roomName} for printer ${displayText}`);

      return {
        ...data,
        displayText,
        buildingCode,
        floorLevel: mappedFloor,
        roomId: matches[0]?.roomId ?? null,
      };
    },
  );
}
