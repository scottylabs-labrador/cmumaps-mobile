import { rejects } from "node:assert/strict";
import { expect, test } from "bun:test";
import { transit_realtime as gtfs } from "gtfs-realtime-bindings";
import {
  createShuttleLiveCache,
  decodeShuttleRealtime,
  normalizeShuttleLive,
} from "./shuttleRealtime.ts";
import {
  localShuttleDate,
  mondayOf,
  shuttleWeek,
  upcomingShuttleVisits,
} from "./shuttleSchedule.ts";
import { createShuttleNetworkCache } from "./shuttleStatic.ts";

const snapshot = {
  agency: [{ agency_name: "CMU", agency_timezone: "America/New_York" }],
  routes: [{ route_id: "r", route_long_name: "NightSafe Transit", route_color: "2D2DFF" }],
  stops: [
    {
      stop_id: "s",
      stop_name: "Campus",
      stop_lat: "40",
      stop_lon: "-79",
      stop_desc: "At the curb",
    },
  ],
  trips: ["fixed", "exact", "approx"].map((trip_id) => ({
    trip_id,
    route_id: "r",
    service_id: "daily",
    shape_id: "shape",
  })),
  stop_times: ["fixed", "exact", "approx"].flatMap((trip_id) => [
    {
      trip_id,
      stop_id: "s",
      stop_sequence: "1",
      arrival_time: "24:00:00",
      departure_time: "24:00:00",
    },
    {
      trip_id,
      stop_id: "s",
      stop_sequence: "2",
      arrival_time: "24:15:00",
      departure_time: "24:16:00",
      pickup_type: "1",
      drop_off_type: "3",
    },
  ]),
  calendar: [
    {
      service_id: "daily",
      start_date: "20260101",
      end_date: "20261231",
      monday: "1",
      tuesday: "1",
      wednesday: "1",
      thursday: "1",
      friday: "1",
      saturday: "0",
      sunday: "0",
    },
  ],
  calendar_dates: [
    { service_id: "daily", date: "20261224", exception_type: "2" },
    { service_id: "daily", date: "20261226", exception_type: "1" },
  ],
  shapes: ["1", "0"].map((shape_pt_sequence) => ({
    shape_id: "shape",
    shape_pt_sequence,
    shape_pt_lat: `40.${shape_pt_sequence}`,
    shape_pt_lon: "-79",
  })),
  frequencies: [
    {
      trip_id: "exact",
      start_time: "24:00:00",
      end_time: "25:00:00",
      headway_secs: "1800",
      exact_times: "1",
    },
    {
      trip_id: "approx",
      start_time: "25:00:00",
      end_time: "26:00:00",
      headway_secs: "900",
      exact_times: "0",
    },
  ],
};

const index = () =>
  createShuttleNetworkCache({
    version: () => Promise.resolve("v1"),
    read: () => Promise.resolve(snapshot),
  }).get();
const now = Date.parse("2026-12-24T04:58:00Z");
const header = { gtfsRealtimeVersion: "2.0", timestamp: now / 1000 };

test("builds the Pittsburgh week, retaining overnight seconds and exception overrides", async () => {
  const { network } = await index();
  expect(mondayOf(localShuttleDate(Date.parse("2026-12-28T04:59:00Z"), network.timezone))).toBe(
    "2026-12-21",
  );
  expect(network.routes[0]).toMatchObject({ color: "#2D2DFF", nightSafe: true });
  expect(network.stops[0]?.description).toBe("At the curb");
  expect(network.shapes[0]?.points.map((point) => point.latitude)).toEqual([40, 40.1]);
  const { days } = shuttleWeek(network, "r", "2026-12-21");
  expect(days.map((day) => day.hasService)).toEqual([true, true, true, false, true, true, false]);
  expect(days[2]?.departures).toEqual([86_400]);
  expect(days[2]?.frequencies.map(({ exact }) => exact)).toEqual([true, false]);
});

test("marks stale reports independently and decodes valid vehicles and loop stop updates", async () => {
  const network = await index();
  const feed = decodeShuttleRealtime(
    gtfs.FeedMessage.encode({
      header,
      entity: [
        ...["live", "stale", "wrong-route"].map((id) => ({
          id,
          vehicle: {
            trip: { tripId: "fixed", routeId: id === "wrong-route" ? "other" : "r" },
            timestamp: id === "stale" ? now / 1000 - 91 : now / 1000,
            position: { latitude: 40, longitude: -79, bearing: 0, speed: 0 },
            occupancyStatus: gtfs.VehiclePosition.OccupancyStatus.EMPTY,
          },
        })),
        {
          id: "trip",
          tripUpdate: {
            trip: { tripId: "fixed" },
            stopTimeUpdate: [
              { stopId: "s" },
              { stopSequence: 1, stopId: "wrong" },
              {
                stopSequence: 2,
                stopId: "s",
                scheduleRelationship: gtfs.TripUpdate.StopTimeUpdate.ScheduleRelationship.SKIPPED,
              },
            ],
          },
        },
        {
          id: "stale-trip",
          tripUpdate: {
            trip: { tripId: "fixed" },
            timestamp: now / 1000 - 91,
            stopTimeUpdate: [{ stopSequence: 1, arrival: { time: now / 1000 + 60 } }],
          },
        },
      ],
    }).finish(),
  );
  const live = normalizeShuttleLive(feed, network, now);
  expect(live.status).toBe("fresh");
  expect(live.vehicles).toMatchObject([
    {
      id: "live",
      occupancyStatus: "EMPTY",
      bearing: 0,
      speedMetersPerSecond: 0,
      lastKnown: false,
      updatedAt: now,
    },
    { id: "stale", lastKnown: true, updatedAt: now - 91_000 },
  ]);
  expect(live.trips).toHaveLength(1);
  expect(live.trips[0]?.visits).toEqual([
    {
      stopId: "s",
      sequence: 2,
      scheduleRelationship: "SKIPPED",
      arrivalAt: null,
      departureAt: null,
    },
  ]);
  expect(normalizeShuttleLive(feed, network, now + 91_000)).toMatchObject({
    status: "stale",
    vehicles: [
      { id: "live", lastKnown: true, updatedAt: now },
      { id: "stale", lastKnown: true, updatedAt: now - 91_000 },
    ],
    trips: [],
  });
});

test("matches a date-less fixed trip across midnight and a frequency update to only its own instance", async () => {
  const indexed = await index();
  const arrival = Date.parse("2026-12-24T05:02:00Z");
  const departure = arrival + 60_000;
  const live = normalizeShuttleLive(
    {
      header,
      entity: [
        {
          id: "fixed",
          tripUpdate: {
            trip: { tripId: "fixed" },
            stopTimeUpdate: [
              {
                stopSequence: 1,
                arrival: { time: arrival / 1000 },
                departure: { time: departure / 1000 },
              },
              {
                stopSequence: 2,
                scheduleRelationship: gtfs.TripUpdate.StopTimeUpdate.ScheduleRelationship.SKIPPED,
              },
            ],
          },
        },
        {
          id: "frequency",
          tripUpdate: {
            trip: { tripId: "exact", startDate: "20261223", startTime: "24:30:00" },
            stopTimeUpdate: [
              { stopSequence: 1, arrival: { time: Date.parse("2026-12-24T05:35:00Z") / 1000 } },
            ],
          },
        },
        {
          id: "ambiguous",
          tripUpdate: { trip: { tripId: "approx" }, stopTimeUpdate: [{ stopSequence: 1 }] },
        },
      ],
    },
    indexed,
    now,
  );
  const upcoming = upcomingShuttleVisits(indexed.network, live, "s", new Set(["r"]), now);
  expect(upcoming.visits.filter((visit) => visit.tripId === "fixed")).toMatchObject([
    { sequence: 1, arrivalAt: arrival, departureAt: departure, source: "realtime" },
    { sequence: 2, scheduleRelationship: "SKIPPED", pickupType: 1, dropOffType: 3 },
  ]);
  expect(
    upcoming.visits.filter((visit) => visit.tripId === "exact" && visit.sequence === 1),
  ).toMatchObject([
    { arrivalAt: Date.parse("2026-12-24T05:00:00Z"), source: "schedule" },
    { arrivalAt: Date.parse("2026-12-24T05:35:00Z"), source: "realtime" },
  ]);
  expect(upcoming.visits.some((visit) => visit.tripId === "approx")).toBe(false);
  expect(upcomingShuttleVisits(indexed.network, live, "s", new Set(), now).visits).toEqual([]);
});

test("uses GTFS service time through the Pittsburgh spring DST change", async () => {
  const indexed = await index();
  const network = {
    ...indexed.network,
    trips: indexed.network.trips.filter(({ id }) => id === "fixed"),
    exceptions: [{ serviceId: "daily", date: "2026-03-08", added: true }],
  };
  const onSunday = Date.parse("2026-03-08T21:00:00Z");
  const upcoming = upcomingShuttleVisits(
    network,
    normalizeShuttleLive(null, indexed, onSunday),
    "s",
    new Set(["r"]),
    onSunday,
  );
  expect(upcoming.visits[0]?.arrivalAt).toBe(Date.parse("2026-03-09T04:00:00Z"));
  expect(upcoming.visits[0]?.source).toBe("schedule");
});

test("coalesces requests, retries an absent snapshot and retains the last valid snapshot", async () => {
  let clock = 0;
  let version = "v1";
  let data: unknown = null;
  let reads = 0;
  const cache = createShuttleNetworkCache(
    {
      version: () => Promise.resolve(version),
      read: () => {
        reads += 1;
        return Promise.resolve(data);
      },
    },
    () => clock,
    100,
    10,
  );
  const first = cache.get();
  expect(cache.get()).toBe(first);
  await rejects(first);
  await rejects(cache.get());
  expect(reads).toBe(1);
  clock = 10;
  data = snapshot;
  expect((await cache.get()).network.version).toBe("v1");
  clock = 110;
  version = "v2";
  data = {};
  expect((await cache.get()).network.version).toBe("v1");
  expect((await cache.get()).network.version).toBe("v1");
});

test("coalesces realtime fetches and holds the last feed on failure", async () => {
  let clock = now;
  let calls = 0;
  const cache = createShuttleLiveCache(
    () => {
      calls += 1;
      return calls === 1 ? Promise.resolve({ header }) : Promise.reject(new Error("outage"));
    },
    () => clock,
    100,
  );
  const first = cache.get();
  expect(cache.get()).toBe(first);
  expect(await first).toEqual({ header });
  expect(await cache.get()).toEqual({ header });
  expect(calls).toBe(1);
  clock += 100;
  expect(await cache.get()).toEqual({ header });
  expect(calls).toBe(2);
});

test("retains only the latest fresh full snapshot through outages and clears it on recovery", async () => {
  const network = await index();
  const vehicle = (id: string): gtfs.IFeedEntity => ({
    id,
    vehicle: { trip: { tripId: "fixed" }, position: { latitude: 40, longitude: -79 } },
  });
  const trip: gtfs.IFeedEntity = {
    id: "trip",
    tripUpdate: {
      trip: { tripId: "fixed" },
      stopTimeUpdate: [{ stopSequence: 1, arrival: { time: now / 1000 + 180 } }],
    },
  };
  let clock = now;
  let incoming = (): Promise<gtfs.IFeedMessage> => Promise.reject(new Error("outage"));
  const cache = createShuttleLiveCache(
    () => incoming(),
    () => clock,
  );
  const live = async () => normalizeShuttleLive(await cache.get(), network, clock);
  const publish = (entity: gtfs.IFeedEntity[], timestamp = clock) => {
    incoming = () =>
      Promise.resolve({ header: { ...header, timestamp: timestamp / 1000 }, entity });
  };

  expect(await live()).toMatchObject({
    status: "unavailable",
    feedAt: null,
    vehicles: [],
    trips: [],
  });

  clock += 15_000;
  publish([vehicle("departed"), vehicle("retained"), trip]);
  expect(await live()).toMatchObject({
    status: "fresh",
    vehicles: [
      { id: "departed", lastKnown: false },
      { id: "retained", lastKnown: false },
    ],
    trips: [{ tripId: "fixed" }],
  });

  clock += 15_000;
  publish([vehicle("retained"), trip]);
  const lastFeedAt = clock;
  expect((await live()).vehicles).toMatchObject([{ id: "retained", lastKnown: false }]);

  clock += 120_000;
  incoming = () => Promise.reject(new Error("outage"));
  const stale = await live();
  expect(stale).toMatchObject({
    status: "stale",
    feedAt: lastFeedAt,
    vehicles: [{ id: "retained", lastKnown: true, updatedAt: lastFeedAt }],
    trips: [],
  });
  const upcoming = upcomingShuttleVisits(network.network, stale, "s", new Set(["r"]), clock);
  expect(upcoming.realtimeStatus).toBe("stale");
  expect(upcoming.visits.length).toBeGreaterThan(0);
  expect(upcoming.visits.every((visit) => visit.source === "schedule")).toBe(true);

  clock += 24 * 60 * 60 * 1000;
  publish([], clock - 91_000);
  expect(await live()).toEqual(stale);

  clock += 15_000;
  incoming = () =>
    Promise.resolve({
      header: {
        ...header,
        timestamp: clock / 1000,
        incrementality: gtfs.FeedHeader.Incrementality.DIFFERENTIAL,
      },
      entity: [],
    });
  expect(await live()).toEqual(stale);

  clock += 15_000;
  publish([]);
  expect(await live()).toMatchObject({ status: "fresh", feedAt: clock, vehicles: [], trips: [] });
});
