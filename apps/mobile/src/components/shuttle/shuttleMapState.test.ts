import { expect, test } from "vite-plus/test";
import type { ShuttleMapOverlay } from "./ShuttleMapLayers";
import { activeShuttleRoutes, indexShuttleMap, isLastKnownVehicle } from "./shuttleMapState";

const hour = 3600;
const trip: ShuttleMapOverlay["network"]["trips"][number] = {
  id: "trip",
  routeId: "route",
  serviceId: "thursday",
  shapeId: "shape",
  visits: [
    {
      stopId: "start",
      arrivalSeconds: 23 * hour,
      departureSeconds: 23 * hour,
      dropOffType: 0,
      pickupType: 0,
      sequence: 1,
    },
    {
      stopId: "end",
      arrivalSeconds: 25 * hour,
      departureSeconds: null,
      dropOffType: 0,
      pickupType: 0,
      sequence: 2,
    },
  ],
  frequencies: [],
};
const base: ShuttleMapOverlay["network"] = {
  version: "version",
  timezone: "America/New_York",
  routes: [],
  shapes: [],
  stops: [],
  trips: [trip],
  calendar: [
    { serviceId: "thursday", weekdays: [4], startDate: "2026-01-01", endDate: "2026-12-31" },
  ],
  exceptions: [],
};

function running(timestamp: string, network = base) {
  return activeShuttleRoutes(indexShuttleMap(network), ["route"], [], Date.parse(timestamp)).has(
    "route",
  );
}

test("keeps a Pittsburgh late-night trip active after the final departure", () => {
  expect(running("2026-01-23T03:59:59Z")).toBe(false);
  expect(running("2026-01-23T04:00:00Z")).toBe(true);
  expect(running("2026-01-23T05:50:00Z")).toBe(true);
  expect(running("2026-01-23T06:00:01Z")).toBe(false);
  expect(running("2026-07-24T04:50:00Z")).toBe(true);
  expect(running("2026-07-24T05:00:01Z")).toBe(false);
});

test("applies removals and additions to the original service date", () => {
  const exceptions = [
    { serviceId: "thursday", date: "2026-01-22", added: false },
    { serviceId: "thursday", date: "2026-01-23", added: true },
  ];
  expect(running("2026-01-23T05:50:00Z", { ...base, exceptions })).toBe(false);
  expect(running("2026-01-24T05:50:00Z", { ...base, exceptions })).toBe(true);
  expect(running("2027-01-01T05:50:00Z")).toBe(true);
  expect(running("2027-01-08T05:50:00Z")).toBe(false);
});

test("uses the GTFS service-day clock across the spring DST transition", () => {
  const network = {
    ...base,
    calendar: [{ ...base.calendar[0]!, weekdays: [7] }],
    trips: [
      {
        ...trip,
        visits: trip.visits.map((visit, index) => ({
          ...visit,
          departureSeconds: null,
          arrivalSeconds: index === 0 ? 30 * 60 : 50 * 60,
        })),
      },
    ],
  };
  // The Sunday's GTFS origin is 23:00 EST on Saturday, before the 02:00 jump.
  expect(running("2026-03-08T04:40:00Z", network)).toBe(true);
  expect(running("2026-03-08T05:40:00Z", network)).toBe(false);
});

test("does not invent exact starts at the end of a frequency window or between trips", () => {
  const frequencyTrip = {
    ...trip,
    visits: trip.visits.map((visit, index) => ({
      ...visit,
      departureSeconds: null,
      arrivalSeconds: index === 0 ? 0 : 15 * 60,
    })),
    frequencies: [
      { startSeconds: 23 * hour, endSeconds: 24 * hour, headwaySeconds: 30 * 60, exact: true },
    ],
  };
  const network = { ...base, trips: [frequencyTrip] };
  expect(running("2026-01-23T04:10:00Z", network)).toBe(true);
  expect(running("2026-01-23T04:20:00Z", network)).toBe(false);
  expect(running("2026-01-23T04:44:00Z", network)).toBe(true);
  expect(running("2026-01-23T05:01:00Z", network)).toBe(false);

  const approximate = {
    ...network,
    trips: [
      {
        ...frequencyTrip,
        frequencies: frequencyTrip.frequencies.map((window) => ({ ...window, exact: false })),
      },
    ],
  };
  expect(running("2026-01-23T04:20:00Z", approximate)).toBe(true);
  expect(running("2026-01-23T05:14:59Z", approximate)).toBe(true);
  expect(running("2026-01-23T05:15:00Z", approximate)).toBe(false);
});

test("only fresh vehicles can confirm activity for visible routes", () => {
  const now = Date.parse("2026-01-23T12:00:00Z");
  const vehicle: ShuttleMapOverlay["vehicles"][number] = {
    id: "bus",
    label: null,
    routeId: "route",
    tripId: "trip",
    serviceDate: null,
    startTime: null,
    scheduleRelationship: "SCHEDULED",
    position: { latitude: 40.444, longitude: -79.945 },
    bearing: 15,
    speedMetersPerSecond: null,
    stopId: null,
    currentStatus: "IN_TRANSIT_TO",
    occupancyStatus: null,
    updatedAt: now - 90_000,
    lastKnown: false,
  };
  const index = indexShuttleMap(base);
  expect(activeShuttleRoutes(index, ["route"], [vehicle], now)).toEqual(new Set(["route"]));
  expect(activeShuttleRoutes(index, [], [vehicle], now)).toEqual(new Set());
  expect(activeShuttleRoutes(index, ["route"], [{ ...vehicle, lastKnown: true }], now)).toEqual(
    new Set(),
  );
  expect(isLastKnownVehicle({ ...vehicle, lastKnown: true, updatedAt: now }, now)).toBe(true);
  expect(activeShuttleRoutes(index, ["route"], [vehicle], now + 1)).toEqual(new Set());
});
