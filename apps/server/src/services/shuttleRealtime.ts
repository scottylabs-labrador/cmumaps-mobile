import type { GeoCoordinate } from "@cmumaps/common";
import { transit_realtime as gtfs } from "gtfs-realtime-bindings";
import { type IndexedShuttleNetwork, serviceDate, shuttleNetworkCache } from "./shuttleStatic.ts";

const realtimeUrl =
  "https://cmu.tripshot.com/v2/gtfs/realtime/CA558DDC-D7F2-4B48-9CAC-DEEA1134F820";
const maxAge = 90_000;
const clockSkew = 30_000;
const maxFeedBytes = 4 * 1024 * 1024;

interface TripInstance {
  tripId: string;
  routeId: string;
  serviceDate: string | null;
  startTime: string | null;
  scheduleRelationship: string;
}

export interface ShuttleVehicle extends TripInstance {
  id: string;
  label: string | null;
  position: GeoCoordinate;
  bearing: number | null;
  speedMetersPerSecond: number | null;
  stopId: string | null;
  currentStatus: string;
  occupancyStatus: string | null;
  /** Unix milliseconds. */
  updatedAt: number;
  lastKnown: boolean;
}

export interface ShuttleTripUpdate extends TripInstance {
  updatedAt: number;
  visits: {
    stopId: string;
    sequence: number;
    scheduleRelationship: string;
    arrivalAt: number | null;
    departureAt: number | null;
  }[];
}

export interface ShuttleLive {
  networkVersion: string;
  status: "fresh" | "stale" | "unavailable";
  /** Unix milliseconds. */
  feedAt: number | null;
  vehicles: ShuttleVehicle[];
  trips: ShuttleTripUpdate[];
}

const epochMs = (value: unknown) => {
  if (value == null) return null;
  const time = Number(value) * 1000;
  return Number.isSafeInteger(time) && time > 0 ? time : null;
};
const freshAt = (time: number, now: number) => now - time <= maxAge && time - now <= clockSkew;
const enumName = (values: Record<number, string>, value: number) => values[value] ?? "UNKNOWN";

function identifyTrip(
  index: IndexedShuttleNetwork,
  descriptor: gtfs.ITripDescriptor | null | undefined,
) {
  if (!descriptor?.tripId) return null;
  const trip = index.trips.get(descriptor.tripId);
  if (!trip || (descriptor.routeId && descriptor.routeId !== trip.routeId)) return null;
  const date = descriptor.startDate;
  const start = descriptor.startTime;
  const instance: TripInstance = {
    tripId: trip.id,
    routeId: trip.routeId,
    serviceDate: date && /^\d{8}$/.test(date) ? serviceDate(date) : null,
    startTime: start && /^\d{1,}:[0-5]\d:[0-5]\d$/.test(start) ? start.padStart(8, "0") : null,
    scheduleRelationship: enumName(
      gtfs.TripDescriptor.ScheduleRelationship,
      descriptor.scheduleRelationship ?? 0,
    ),
  };
  return { trip, instance };
}

export function normalizeShuttleLive(
  feed: gtfs.IFeedMessage | null,
  index: IndexedShuttleNetwork,
  now: number,
): ShuttleLive {
  const feedAt = epochMs(feed?.header.timestamp);
  const result: ShuttleLive = {
    networkVersion: index.network.version,
    status: !feed || feedAt === null ? "unavailable" : freshAt(feedAt, now) ? "fresh" : "stale",
    feedAt,
    vehicles: [],
    trips: [],
  };
  if (!feed || feedAt === null || feedAt - now > clockSkew) return result;

  for (const entity of feed.entity ?? []) {
    if (entity.isDeleted) continue;
    const vehicle = entity.vehicle;
    if (vehicle?.position) {
      const match = identifyTrip(index, vehicle.trip);
      const { latitude, longitude, bearing, speed } = vehicle.position;
      const updatedAt = epochMs(vehicle.timestamp) ?? feedAt;
      if (
        match &&
        updatedAt - now <= clockSkew &&
        Math.abs(latitude) <= 90 &&
        Math.abs(longitude) <= 180 &&
        !["CANCELED", "DELETED"].includes(match.instance.scheduleRelationship)
      ) {
        result.vehicles.push({
          ...match.instance,
          id: vehicle.vehicle?.id || entity.id,
          label: vehicle.vehicle?.label || null,
          position: { latitude, longitude },
          bearing: bearing != null && bearing >= 0 && bearing < 360 ? bearing : null,
          speedMetersPerSecond:
            speed != null && Number.isFinite(speed) && speed >= 0 ? speed : null,
          stopId: vehicle.stopId && index.stops.has(vehicle.stopId) ? vehicle.stopId : null,
          currentStatus: enumName(
            gtfs.VehiclePosition.VehicleStopStatus,
            vehicle.currentStatus ?? 2,
          ),
          occupancyStatus:
            vehicle.occupancyStatus == null
              ? null
              : enumName(gtfs.VehiclePosition.OccupancyStatus, vehicle.occupancyStatus),
          updatedAt,
          lastKnown: result.status !== "fresh" || !freshAt(updatedAt, now),
        });
      }
    }
    const update = entity.tripUpdate;
    if (!update || result.status !== "fresh") continue;
    const match = identifyTrip(index, update.trip);
    const updatedAt = epochMs(update.timestamp) ?? feedAt;
    if (!match || !freshAt(updatedAt, now)) continue;
    // Frequency templates repeat: never apply an ambiguous update to multiple departures.
    if (match.trip.frequencies.length && (!match.instance.serviceDate || !match.instance.startTime))
      continue;
    const visits = (update.stopTimeUpdate ?? []).flatMap((entry) => {
      let visit;
      if (entry.stopSequence != null) {
        visit = match.trip.visits.find((item) => item.sequence === entry.stopSequence);
      } else if (entry.stopId) {
        const matches = match.trip.visits.filter((item) => item.stopId === entry.stopId);
        if (matches.length === 1) [visit] = matches;
      }
      if (!visit || (entry.stopId && entry.stopId !== visit.stopId)) return [];
      const scheduleRelationship = enumName(
        gtfs.TripUpdate.StopTimeUpdate.ScheduleRelationship,
        entry.scheduleRelationship ?? 0,
      );
      const hasTime =
        scheduleRelationship !== "SKIPPED" &&
        scheduleRelationship !== "NO_DATA" &&
        !["CANCELED", "DELETED"].includes(match.instance.scheduleRelationship);
      return [
        {
          stopId: visit.stopId,
          sequence: visit.sequence,
          scheduleRelationship,
          arrivalAt: hasTime ? epochMs(entry.arrival?.time) : null,
          departureAt: hasTime ? epochMs(entry.departure?.time) : null,
        },
      ];
    });
    result.trips.push({ ...match.instance, updatedAt, visits });
  }
  return result;
}

async function fetchRealtime(): Promise<gtfs.IFeedMessage> {
  const response = await fetch(realtimeUrl, { signal: AbortSignal.timeout(8_000) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`TripShot realtime request failed: HTTP ${response.status}`);
  }
  let size = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxFeedBytes)
      throw new Error("TripShot realtime response exceeds the download limit");
    chunks.push(chunk);
  }
  return decodeShuttleRealtime(Buffer.concat(chunks, size));
}

export function decodeShuttleRealtime(bytes: Uint8Array): gtfs.IFeedMessage {
  const feed = gtfs.FeedMessage.toObject(gtfs.FeedMessage.decode(bytes), {
    longs: Number,
    enums: Number,
  }) as gtfs.IFeedMessage;
  if (
    feed.header.incrementality === gtfs.FeedHeader.Incrementality.DIFFERENTIAL ||
    epochMs(feed.header.timestamp) === null
  ) {
    throw new Error("Expected a timestamped full TripShot realtime snapshot");
  }
  return feed;
}

export function createShuttleLiveCache(
  load: () => Promise<gtfs.IFeedMessage>,
  now = Date.now,
  refreshMs = 15_000,
) {
  let current: gtfs.IFeedMessage | null = null;
  let inFlight: Promise<gtfs.IFeedMessage | null> | undefined;
  let nextCheck = 0;
  return {
    get() {
      if (inFlight) return inFlight;
      if (now() < nextCheck) return Promise.resolve(current);
      inFlight = Promise.resolve()
        .then(load)
        .then((feed) => {
          const incoming = epochMs(feed.header.timestamp);
          if (
            feed.header.incrementality !== gtfs.FeedHeader.Incrementality.DIFFERENTIAL &&
            incoming !== null &&
            incoming >= (epochMs(current?.header.timestamp) ?? 0) &&
            freshAt(incoming, now())
          )
            current = feed;
          return current;
        })
        .catch(() => current)
        .finally(() => {
          nextCheck = now() + refreshMs;
          inFlight = undefined;
        });
      return inFlight;
    },
  };
}

const realtime = createShuttleLiveCache(fetchRealtime);
export async function getShuttleLive(index?: IndexedShuttleNetwork) {
  const network = index ?? (await shuttleNetworkCache.get());
  return normalizeShuttleLive(await realtime.get(), network, Date.now());
}
