import { expect, test } from "vite-plus/test";
import {
  readShuttleStack,
  shuttleBack,
  shuttleBounds,
  shuttleMonday,
  shuttleStackKey,
  shuttleToday,
  shiftShuttleDate,
  visibleShuttleRoutes,
  visitTiming,
} from "./shuttleSession";
import type { ShuttleNetwork } from "@/api/client";

test("keeps an intentionally empty stack, deduplicates IDs, and uses separate account keys", () => {
  expect(readShuttleStack(null)).toBeNull();
  expect(readShuttleStack("[]")).toEqual([]);
  expect(readShuttleStack('["a","b","a"]')).toEqual(["a", "b"]);
  expect(readShuttleStack('["a",4]')).toBeNull();
  expect(shuttleStackKey("a/b")).not.toBe(shuttleStackKey("a_b"));
  expect(shuttleStackKey("a/b")).toMatch(/^[a-zA-Z0-9._-]+$/);
});

test("Back unwinds preview, search, and Shuttle without changing the stack", () => {
  const preview = { kind: "route", id: "preview" } as const;
  const search = { kind: "search" } as const;
  const map = { kind: "map" } as const;
  expect(visibleShuttleRoutes(preview, ["added"])).toEqual(["preview"]);
  expect(shuttleBack(preview)).toEqual(search);
  expect(visibleShuttleRoutes(search, ["added"])).toEqual(["added"]);
  expect(shuttleBack(search)).toEqual(map);
  expect(shuttleBack(map)).toBeNull();
  expect(visibleShuttleRoutes(map, [])).toEqual([]);
});

test("the preview frame excludes other routes and an empty stack has no camera target", () => {
  const point = (latitude: number, longitude: number) => ({ latitude, longitude });
  const trip = (id: string) => ({
    id,
    shapeId: id,
    routeId: id,
    serviceId: "daily",
    visits: [],
    frequencies: [],
  });
  const network = {
    version: "v1",
    timezone: "America/New_York",
    routes: [],
    stops: [],
    trips: [trip("preview"), trip("other")],
    calendar: [],
    exceptions: [],
    shapes: [
      { id: "preview", points: [point(40.4, -80), point(40.5, -80.1)] },
      { id: "other", points: [point(40.9, -80.8), point(40.95, -80.9)] },
    ],
  } satisfies ShuttleNetwork;
  expect(shuttleBounds(network, [], 0.5, false)).toBeNull();
  const preview = shuttleBounds(network, ["preview"], 0.5, true);
  const all = shuttleBounds(network, ["preview", "other"], 0.5, false);
  expect(preview?.longitude).toBeCloseTo(-80.05);
  expect(all?.longitude).toBeCloseTo(-80.45);
  expect(all?.longitudeDelta).toBeGreaterThan(preview?.longitudeDelta ?? Infinity);
});

test("uses Pittsburgh's service date around midnight, independent of device timezone", () => {
  const day = shuttleToday(Date.parse("2026-12-28T03:00:00Z"));
  expect(day).toBe("2026-12-27");
  expect(shuttleMonday(day)).toBe("2026-12-21");
  expect(shiftShuttleDate(day, 7)).toBe("2027-01-03");
});

test("keeps matching arrival and departure times without inventing missing or skipped times", () => {
  const visit = {
    routeId: "a",
    tripId: "b",
    sequence: 1,
    arrivalAt: 1000,
    departureAt: 1000,
    scheduleRelationship: "SCHEDULED",
    source: "realtime",
    pickupType: 0,
    dropOffType: 0,
  } as const;
  expect(visitTiming(visit)).toEqual({ arrival: 1000, departure: 1000 });
  expect(visitTiming({ ...visit, departureAt: null })).toEqual({ arrival: 1000, departure: null });
  expect(visitTiming({ ...visit, departureAt: 1200 })).toEqual({ arrival: 1000, departure: 1200 });
  expect(visitTiming({ ...visit, departureAt: 1200, scheduleRelationship: "SKIPPED" })).toEqual({
    arrival: null,
    departure: null,
  });
});
