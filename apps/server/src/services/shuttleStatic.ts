import type { GeoCoordinate } from "@cmumaps/common";
import { createS3Client, readS3Env } from "@cmumaps/common/src/s3.ts";
import {
  SHUTTLES_KEY,
  type ShuttleStaticFeed,
  shuttleStaticSchema,
} from "@cmumaps/common/src/shuttleStaticSchema.ts";

export interface ShuttleStopVisit {
  stopId: string;
  sequence: number;
  arrivalSeconds: number | null;
  departureSeconds: number | null;
  pickupType: number;
  dropOffType: number;
}

export interface ShuttleTrip {
  id: string;
  routeId: string;
  serviceId: string;
  shapeId: string;
  visits: ShuttleStopVisit[];
  frequencies: {
    startSeconds: number;
    endSeconds: number;
    headwaySeconds: number;
    exact: boolean;
  }[];
}

export interface ShuttleNetwork {
  version: string;
  timezone: string;
  routes: {
    id: string;
    name: string;
    longName: string;
    color: string | null;
    nightSafe: boolean;
  }[];
  stops: { id: string; name: string; description: string | null; position: GeoCoordinate }[];
  shapes: { id: string; points: GeoCoordinate[] }[];
  trips: ShuttleTrip[];
  /** Active weekdays are ISO weekday numbers (Monday = 1). Dates use YYYY-MM-DD. */
  calendar: { serviceId: string; weekdays: number[]; startDate: string; endDate: string }[];
  exceptions: { serviceId: string; date: string; added: boolean }[];
}

export const serviceDate = (date: string) =>
  `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`;
const seconds = (time: string) =>
  time.split(":").reduce((total, component) => total * 60 + Number(component), 0);
const weekdays = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export function normalizeShuttleNetwork(feed: ShuttleStaticFeed, version: string): ShuttleNetwork {
  const pendingTrips = new Map<string, ShuttleTrip>();
  for (const row of feed.trips) {
    pendingTrips.set(row.trip_id, {
      id: row.trip_id,
      routeId: row.route_id,
      serviceId: row.service_id,
      shapeId: row.shape_id,
      visits: [],
      frequencies: [],
    });
  }
  for (const row of feed.stop_times) {
    pendingTrips.get(row.trip_id)?.visits.push({
      stopId: row.stop_id,
      sequence: Number(row.stop_sequence),
      arrivalSeconds: row.arrival_time ? seconds(row.arrival_time) : null,
      departureSeconds: row.departure_time ? seconds(row.departure_time) : null,
      pickupType: Number(row.pickup_type || "0"),
      dropOffType: Number(row.drop_off_type || "0"),
    });
  }
  for (const row of feed.frequencies ?? []) {
    pendingTrips.get(row.trip_id)?.frequencies.push({
      startSeconds: seconds(row.start_time),
      endSeconds: seconds(row.end_time),
      headwaySeconds: Number(row.headway_secs),
      exact: row.exact_times === "1",
    });
  }
  const trips = [...pendingTrips.values()];
  for (const trip of trips) {
    trip.visits.sort((a, b) => a.sequence - b.sequence);
    trip.frequencies.sort((a, b) => a.startSeconds - b.startSeconds);
  }
  type Point = ShuttleStaticFeed["shapes"][number];
  const points = new Map<string, Point[]>();
  for (const row of feed.shapes) {
    const shape = points.get(row.shape_id);
    if (shape) shape.push(row);
    else points.set(row.shape_id, [row]);
  }
  const timezone = feed.agency[0]?.agency_timezone;
  if (!timezone || feed.agency.some((agency) => agency.agency_timezone !== timezone)) {
    throw new Error("Expected a single shuttle agency timezone");
  }
  return {
    version,
    timezone,
    routes: feed.routes.map((row) => {
      const longName = row.route_long_name?.trim() || row.route_short_name?.trim() || row.route_id;
      const color = row["route_color"];
      return {
        id: row.route_id,
        name: row.route_short_name?.trim() || longName,
        longName,
        color: color && /^[a-f\d]{6}$/i.test(color) ? `#${color}` : null,
        nightSafe: /^NightSafe\b/i.test(longName),
      };
    }),
    stops: feed.stops.map((row) => ({
      id: row.stop_id,
      name: row.stop_name,
      description: row["stop_desc"]?.trim() || null,
      position: { latitude: Number(row.stop_lat), longitude: Number(row.stop_lon) },
    })),
    shapes: [...points].map(([id, shape]) => ({
      id,
      points: shape
        .sort((a, b) => Number(a.shape_pt_sequence) - Number(b.shape_pt_sequence))
        .map((row) => ({
          latitude: Number(row.shape_pt_lat),
          longitude: Number(row.shape_pt_lon),
        })),
    })),
    trips,
    calendar: (feed.calendar ?? []).map((row) => ({
      serviceId: row.service_id,
      weekdays: weekdays.flatMap((day, index) => (row[day] === "1" ? [index + 1] : [])),
      startDate: serviceDate(row.start_date),
      endDate: serviceDate(row.end_date),
    })),
    exceptions: (feed.calendar_dates ?? []).map((row) => ({
      serviceId: row.service_id,
      date: serviceDate(row.date),
      added: row.exception_type === "1",
    })),
  };
}

export interface IndexedShuttleNetwork {
  network: ShuttleNetwork;
  trips: ReadonlyMap<string, ShuttleTrip>;
  stops: ReadonlySet<string>;
}

export function createShuttleNetworkCache(
  source: { version: () => Promise<string>; read: () => Promise<unknown> },
  now = Date.now,
  refreshMs = 15 * 60_000,
  retryMs = 30_000,
) {
  let current: IndexedShuttleNetwork | undefined;
  let inFlight: Promise<IndexedShuttleNetwork> | undefined;
  let nextCheck = 0;
  let lastError: unknown;
  return {
    get(): Promise<IndexedShuttleNetwork> {
      if (inFlight) return current ? Promise.resolve(current) : inFlight;
      if (now() < nextCheck) return current ? Promise.resolve(current) : Promise.reject(lastError);
      inFlight = Promise.resolve()
        .then(async () => {
          const version = await source.version();
          if (current?.network.version !== version) {
            const network = normalizeShuttleNetwork(
              shuttleStaticSchema.parse(await source.read()),
              version,
            );
            // Avoid assigning a version to bytes published while the read was in flight.
            if ((await source.version()) !== version)
              throw new Error("Shuttle snapshot changed during read");
            current = {
              network,
              trips: new Map(network.trips.map((trip) => [trip.id, trip])),
              stops: new Set(network.stops.map((stop) => stop.id)),
            };
          }
          nextCheck = now() + refreshMs;
          return current;
        })
        .catch((error: unknown) => {
          lastError = error;
          nextCheck = now() + retryMs;
          if (current) return current;
          throw error;
        })
        .finally(() => {
          inFlight = undefined;
        });
      // Serve the last good index while revalidating it in the background.
      return current ? Promise.resolve(current) : inFlight;
    },
  };
}

let store: ReturnType<typeof createS3Client> | undefined;
const getStore = () => (store ??= createS3Client(readS3Env()));
export const shuttleNetworkCache = createShuttleNetworkCache({
  version: async () => (await getStore().stat(SHUTTLES_KEY)).etag,
  read: () => getStore().readJson(SHUTTLES_KEY),
});
