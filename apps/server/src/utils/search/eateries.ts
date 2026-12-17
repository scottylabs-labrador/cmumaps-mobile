import type { EateryDetails } from "@cmumaps/common";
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
