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
  const targets = new Map<string, string>();
  return snapshot.map(
    ({ sourceBuilding, destination, buildingCode, floorLevel, roomName, ...data }) => {
      const displayText = `${sourceBuilding}, ${destination}`;
      if (labels.has(displayText)) throw new Error(`Duplicate printer label: ${displayText}`);
      labels.add(displayText);

      if (!buildings.some((entry) => entry.buildingCode === buildingCode)) {
        throw new Error(`Printer ${displayText} refers to unknown building ${buildingCode}`);
      }
      if (
        floorLevel === null ||
        !floors.some(
          (entry) => entry.buildingCode === buildingCode && entry.floorLevel === floorLevel,
        )
      ) {
        throw new Error(
          `Printer ${displayText} has no mapped floor in ${buildingCode} (snapshot floor: ${floorLevel ?? "none"})`,
        );
      }
      const matches =
        roomName !== null
          ? rooms.filter(
              (entry) =>
                entry.buildingCode === buildingCode &&
                entry.floorLevel === floorLevel &&
                entry.name === roomName,
            )
          : [];
      if (matches.length > 1)
        throw new Error(`Ambiguous room ${roomName} for printer ${displayText}`);

      const roomId = matches[0]?.roomId ?? null;
      // A Room and its containing Floor are different map targets.
      const target = roomId === null ? ["Floor", buildingCode, floorLevel] : ["Room", roomId];
      const key = JSON.stringify(target);
      const existing = targets.get(key);
      if (existing !== undefined) {
        throw new Error(
          `Duplicate printer map target (${target.join(" ")}): ${existing} and ${displayText}`,
        );
      }
      targets.set(key, displayText);

      return {
        ...data,
        displayText,
        buildingCode,
        floorLevel,
        roomId,
      };
    },
  );
}
