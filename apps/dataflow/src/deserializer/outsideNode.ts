import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

// An outside pin farther than this from every outside node is a mapping mistake.
export const MAX_OUTSIDE_METERS = 30;

export function outsideNodeDistance(
  latitude: SQLWrapper,
  longitude: SQLWrapper,
  targetLatitude: number,
  targetLongitude: number,
): SQL<number> {
  return sql<number>`sqrt(power((${latitude} - ${targetLatitude}) * 111000, 2) + power((${longitude} - ${targetLongitude}) * 84500, 2))`;
}
