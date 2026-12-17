import type { building, floor, printer, room } from "@cmumaps/db/schema";
import type { PrinterSnapshot } from "../schemas/printers.ts";

type Building = Pick<typeof building.$inferSelect, "buildingCode" | "name">;
type Floor = Pick<typeof floor.$inferSelect, "buildingCode" | "floorLevel">;
type Room = Pick<typeof room.$inferInsert, "buildingCode" | "floorLevel" | "name">;

const displayOverrides = new Map([
  ["Margaret Morrison Plaza (MMP), Intersection Lounge", "Intersection Lounge"],
  ["Wean Hall, Sorrells Library, Floor 4", "Wean Hall Sorrells Library"],
  ["Scaife Hall, Floor 2 Common Area", "Scaife Hall Floor 2 Common Area"],
  ["Cyert Hall, Floor 1 (Atrium)", "Cyert Hall Floor 1 (Atrium)"],
]);

function printerDisplayText(
  sourceBuilding: string,
  destination: string,
  buildingName: string,
  floorLevel: string,
  roomName: string | null,
): string {
  const override = displayOverrides.get(`${sourceBuilding}, ${destination}`);
  const label =
    override ??
    (roomName !== null ? `${buildingName} ${roomName}` : `${buildingName} Floor ${floorLevel}`);
  return `${label} Printer`;
}

export function buildPrinterRows(
  snapshot: PrinterSnapshot,
  { buildings, floors, rooms }: { buildings: Building[]; floors: Floor[]; rooms: Room[] },
): (typeof printer.$inferInsert)[] {
  const labels = new Set<string>();
  const targets = new Map<string, string>();
  return snapshot.map(
    ({ sourceBuilding, destination, buildingCode, floorLevel, roomName, ...data }) => {
      const buildingRow = buildings.find((entry) => entry.buildingCode === buildingCode);
      if (!buildingRow) {
        throw new Error(
          `Printer ${sourceBuilding}, ${destination} refers to unknown building ${buildingCode}`,
        );
      }
      if (
        floorLevel === null ||
        !floors.some(
          (entry) => entry.buildingCode === buildingCode && entry.floorLevel === floorLevel,
        )
      ) {
        throw new Error(
          `Printer ${sourceBuilding}, ${destination} has no mapped floor in ${buildingCode} (snapshot floor: ${floorLevel ?? "none"})`,
        );
      }
      const displayText = printerDisplayText(
        sourceBuilding,
        destination,
        buildingRow.name,
        floorLevel,
        roomName,
      );
      if (labels.has(displayText)) throw new Error(`Duplicate printer label: ${displayText}`);
      labels.add(displayText);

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

      const matchedName = matches[0]?.name ?? null;
      // A Room and its containing Floor are different map targets.
      const target =
        matchedName === null
          ? ["Floor", buildingCode, floorLevel]
          : ["Room", buildingCode, matchedName];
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
        roomName: matchedName,
      };
    },
  );
}
