import type { GeoCoordinate } from "./types/index.ts";

/**
 * Where an Eatery is open relative to one evaluation time.
 *
 * - open: inside an opening interval. `closesAt` is its end.
 * - opensLater: closed now, with an opening later the same Pittsburgh day. `opensAt` is the first.
 * - closed: CMU Dining published today's schedule and nothing remains open.
 * - unavailable: CMU Dining did not publish today's schedule.
 */
export type EateryAvailabilityCategory = "open" | "opensLater" | "closed" | "unavailable";

export interface EateryAvailability {
  category: EateryAvailabilityCategory;
  /** Unix milliseconds. Set for `opensLater`. */
  opensAt: number | null;
  /** Unix milliseconds. Set for `open`. */
  closesAt: number | null;
}

export interface EateryDetails {
  /** The CMU Dining concept ID. */
  id: string;
  name: string;
  location: string;
  description: string | null;
  imageUrl: string | null;
  menuUrl: string | null;
  /** The Room target. All three are null for an Eatery shown at an outside point. */
  buildingCode: string | null;
  floorLevel: string | null;
  roomName: string | null;
  /** The outside Node target. Null for an Eatery shown at a Room. */
  nodeId: string | null;
  labelPosition: GeoCoordinate;
  /** Opening intervals as Unix milliseconds. */
  hours: { start: number; end: number }[];
  /** Pittsburgh dates (YYYY-MM-DD) CMU Dining published, including dates marked closed. */
  publishedScheduleDates: string[];
  /** Present only on Food Scope results. */
  availability?: EateryAvailability;
}
