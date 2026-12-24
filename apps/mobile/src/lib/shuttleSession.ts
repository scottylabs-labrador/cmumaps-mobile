import type { Region } from "react-native-maps";
import type { ShuttleNetwork, ShuttleUpcoming } from "@/api/client";

export type ShuttleView = { kind: "map" } | { kind: "search" } | { kind: "route"; id: string };
export const shuttleBack = (view: ShuttleView): ShuttleView | null =>
  view.kind === "route" ? { kind: "search" } : view.kind === "search" ? { kind: "map" } : null;

export const shuttleStackKey = (account: string) =>
  `cmumaps.shuttleRoutes.${Array.from({ length: account.length }, (_, index) => account.charCodeAt(index).toString(16)).join("_")}`;

export const readShuttleStack = (value: string | null): string[] | null => {
  if (value === null) return null;
  try {
    const decoded: unknown = JSON.parse(value);
    return Array.isArray(decoded) &&
      decoded.every((item): item is string => typeof item === "string")
      ? [...new Set(decoded)]
      : null;
  } catch {
    return null;
  }
};

export const visibleShuttleRoutes = (view: ShuttleView, added: readonly string[]) =>
  view.kind === "route" ? [view.id] : added;

export function shuttleBounds(
  network: ShuttleNetwork,
  routeIds: readonly string[],
  aspect: number,
  preview: boolean,
): Region | null {
  const routes = new Set(routeIds);
  const shapeIds = new Set(
    network.trips.filter((trip) => routes.has(trip.routeId)).map((trip) => trip.shapeId),
  );
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const shape of network.shapes) {
    if (!shapeIds.has(shape.id)) continue;
    for (const { latitude, longitude } of shape.points) {
      north = Math.max(north, latitude);
      south = Math.min(south, latitude);
      east = Math.max(east, longitude);
      west = Math.min(west, longitude);
    }
  }
  if (!Number.isFinite(north)) return null;
  const latitudeDelta = Math.max((north - south) * 1.65, ((east - west) * 1.25) / aspect, 0.003);
  return {
    latitude: (north + south) / 2 - (preview ? latitudeDelta * 0.035 : 0),
    longitude: (east + west) / 2,
    latitudeDelta,
    longitudeDelta: latitudeDelta * aspect,
  };
}

export const shiftShuttleDate = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function shuttleMonday(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  return shiftShuttleDate(date, 1 - weekday);
}

export function shuttleToday(now: number, timeZone = "America/New_York") {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (name: string) => parts.find(({ type }) => type === name)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function visitTiming(visit: ShuttleUpcoming["visits"][number]) {
  if (visit.scheduleRelationship === "SKIPPED") return { arrival: null, departure: null };
  return {
    arrival: visit.arrivalAt,
    departure: visit.departureAt !== visit.arrivalAt ? visit.departureAt : null,
  };
}
