import type { eatery } from "@cmumaps/db/schema";
import type { EaterySnapshot, EateryTarget } from "../schemas/eateries.ts";

type EateryRow = typeof eatery.$inferInsert;
const roomKey = (buildingCode: string, floorLevel: string, name: string) =>
  JSON.stringify([buildingCode, floorLevel, name]);

export function buildEateryRows(
  snapshot: EaterySnapshot,
  rooms: readonly { buildingCode: string; floorLevel: string; name: string }[],
  targets: ReadonlyMap<number, EateryTarget>,
) {
  const availableRooms = new Set(
    rooms.map(({ buildingCode, floorLevel, name }) => roomKey(buildingCode, floorLevel, name)),
  );
  const scrapedAt = new Date(snapshot.scrapedAt);
  const rows: EateryRow[] = [];
  const omitted: string[] = [];
  for (const { schedule, ...listing } of snapshot.listings) {
    const label = `${listing.conceptId} (${listing.name})`;
    const target = targets.get(listing.conceptId);
    if (!target) {
      omitted.push(`${label}: no map target`);
      continue;
    }
    let destination: Pick<EateryRow, "buildingCode" | "roomName" | "latitude" | "longitude">;
    if ("outside" in target) {
      destination = { buildingCode: null, roomName: null, ...target.outside };
    } else {
      const { buildingCode, floorLevel, room } = target;
      if (!availableRooms.has(roomKey(buildingCode, floorLevel, room))) {
        omitted.push(`${label}: no Room for ${buildingCode} ${floorLevel} / ${room}`);
        continue;
      }
      destination = { buildingCode, roomName: room, latitude: null, longitude: null };
    }
    // The database and API use a flat list of merged intervals and separate date coverage.
    const hours: EateryRow["hours"] = [];
    for (const interval of Object.values(schedule)
      .flat()
      .sort((a, b) => a.start - b.start)) {
      const last = hours.at(-1);
      if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
      else hours.push({ ...interval });
    }
    rows.push({
      ...listing,
      ...destination,
      hours,
      publishedScheduleDates: Object.keys(schedule).sort(),
      scrapedAt,
    });
  }
  if (!rows.length) throw new Error(`No eateries have valid map targets: ${omitted.join("; ")}`);
  return { rows, omitted };
}
