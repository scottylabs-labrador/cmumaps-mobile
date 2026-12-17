import type { EateryAvailability, EateryDetails } from "@cmumaps/common";
import type { eatery, node, room } from "@cmumaps/db/schema";
import { parseQuery } from "./parse.ts";
import type { Document } from "./types.ts";

export type EateryRow = typeof eatery.$inferSelect & {
  room: Pick<typeof room.$inferSelect, "floorLevel" | "labelLatitude" | "labelLongitude"> | null;
  node: Pick<typeof node.$inferSelect, "latitude" | "longitude"> | null;
};

/**
 * Turn one persisted Eatery into a search document. Eateries that share a Room stay distinct
 * because the document is keyed by CMU Dining concept ID, not by its target.
 */
export function eateryToDocument(row: EateryRow): { doc: Document; terms: string[] } | null {
  const { room, node } = row;
  const atRoom = row.buildingCode !== null && row.roomName !== null;
  const labelPosition =
    atRoom && room
      ? { latitude: room.labelLatitude, longitude: room.labelLongitude }
      : !atRoom && node
        ? { latitude: node.latitude, longitude: node.longitude }
        : null;
  if (!labelPosition) return null;

  const eatery: EateryDetails = {
    id: String(row.conceptId),
    name: row.name,
    location: row.location,
    description: row.description,
    imageUrl: row.imageUrl,
    menuUrl: row.menuUrl,
    buildingCode: row.buildingCode,
    floorLevel: atRoom ? (room?.floorLevel ?? null) : null,
    roomName: row.roomName,
    nodeId: row.nodeId,
    labelPosition,
    hours: row.hours,
    publishedScheduleDates: row.publishedScheduleDates,
  };
  const terms = [row.name, row.location, row.description ?? ""].flatMap(parseQuery);
  return {
    doc: {
      id: eatery.id,
      nameWithSpace: row.name,
      fullNameWithSpace: `${row.name}, ${row.location}`,
      labelPosition,
      type: "eatery",
      ...(eatery.buildingCode && eatery.floorLevel
        ? { floor: { buildingCode: eatery.buildingCode, level: eatery.floorLevel } }
        : {}),
      alias: "Eatery",
      numTerms: terms.length,
      eatery,
    },
    terms,
  };
}

const pittsburghDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Where an Eatery stands at one instant. Opening intervals are start-inclusive and
 * end-exclusive. "Today" is the Pittsburgh calendar day containing `now`, so it is 23 or 25
 * hours long on a clock change.
 */
export function eateryAvailability(
  { hours, publishedScheduleDates }: Pick<EateryDetails, "hours" | "publishedScheduleDates">,
  now: number,
): EateryAvailability {
  const today = pittsburghDate.format(now);
  let closesAt: number | null = null;
  let opensAt: number | null = null;
  for (const { start, end } of hours) {
    if (start <= now && now < end) {
      closesAt = Math.max(closesAt ?? end, end);
    } else if (start > now && pittsburghDate.format(start) === today) {
      opensAt = Math.min(opensAt ?? start, start);
    }
  }
  if (closesAt !== null) return { category: "open", opensAt: null, closesAt };
  if (opensAt !== null) return { category: "opensLater", opensAt, closesAt: null };
  // Without a published date for today, nothing proves the Eatery is closed.
  return {
    category: publishedScheduleDates.includes(today) ? "closed" : "unavailable",
    opensAt: null,
    closesAt: null,
  };
}

const categoryOrder = { open: 0, opensLater: 1, closed: 2, unavailable: 3 } as const;

/**
 * Open now by soonest closing, then opening later today by soonest opening, then the rest.
 * Zero means the two are equal, so the caller breaks the tie with relevance.
 */
export function compareEateryAvailability(a: EateryAvailability, b: EateryAvailability): number {
  if (a.category !== b.category) return categoryOrder[a.category] - categoryOrder[b.category];
  if (a.category === "open") return (a.closesAt ?? 0) - (b.closesAt ?? 0);
  if (a.category === "opensLater") return (a.opensAt ?? 0) - (b.opensAt ?? 0);
  return 0;
}
