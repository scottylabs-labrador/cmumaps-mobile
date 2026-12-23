import type { ShuttleLive, ShuttleTripUpdate } from "./shuttleRealtime.ts";
import type { ShuttleNetwork, ShuttleTrip } from "./shuttleStatic.ts";

const dayMs = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

function localParts(timestamp: number, timezone: string) {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timezone, formatter);
  }
  return Object.fromEntries(
    formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]),
  );
}

export function localShuttleDate(timestamp: number, timezone: string) {
  const parts = localParts(timestamp, timezone);
  return `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
}

const utcDate = (date: string) => Date.parse(`${date}T00:00:00Z`);
const isoDate = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);
export const isoWeekday = (date: string) => new Date(utcDate(date)).getUTCDay() || 7;
const addDays = (date: string, days: number) => isoDate(utcDate(date) + days * dayMs);
export const mondayOf = (date: string) => addDays(date, 1 - isoWeekday(date));

function serviceDayStart(date: string, timezone: string) {
  // GTFS measures elapsed seconds from local noon minus 12 hours, including DST days.
  const noon = utcDate(date) + dayMs / 2;
  const parts = localParts(noon, timezone);
  const localAsUtc = Date.parse(
    `${parts["year"]}-${parts["month"]}-${parts["day"]}T${parts["hour"]}:${parts["minute"]}:${parts["second"]}Z`,
  );
  return utcDate(date) - (localAsUtc - noon);
}

function hasService(network: ShuttleNetwork, serviceId: string, date: string) {
  const exception = network.exceptions.find(
    (row) => row.serviceId === serviceId && row.date === date,
  );
  if (exception) return exception.added;
  return network.calendar.some(
    (row) =>
      row.serviceId === serviceId &&
      date >= row.startDate &&
      date <= row.endDate &&
      row.weekdays.includes(isoWeekday(date)),
  );
}

function firstDeparture(trip: ShuttleTrip) {
  const first = trip.visits[0];
  return first?.departureSeconds ?? first?.arrivalSeconds ?? null;
}

export interface ShuttleWeek {
  routeId: string;
  timezone: string;
  weekStart: string;
  days: {
    date: string;
    hasService: boolean;
    departures: number[];
    frequencies: ShuttleTrip["frequencies"];
  }[];
}

export function shuttleWeek(
  network: ShuttleNetwork,
  routeId: string,
  weekStart: string,
): ShuttleWeek {
  const trips = network.trips.filter((trip) => trip.routeId === routeId);
  return {
    routeId,
    timezone: network.timezone,
    weekStart,
    days: Array.from({ length: 7 }, (_, index) => {
      const date = addDays(weekStart, index);
      const running = trips.filter((trip) => hasService(network, trip.serviceId, date));
      const departures = running.flatMap((trip) => {
        const first = firstDeparture(trip);
        return !trip.frequencies.length && first !== null ? [first] : [];
      });
      return {
        date,
        hasService: running.length > 0,
        departures: [...new Set(departures)].sort((a, b) => a - b),
        frequencies: [
          ...new Map(
            running.flatMap((trip) => trip.frequencies).map((row) => [JSON.stringify(row), row]),
          ).values(),
        ].sort((a, b) => a.startSeconds - b.startSeconds),
      };
    }),
  };
}

export interface ShuttleUpcomingVisit {
  routeId: string;
  tripId: string;
  sequence: number;
  arrivalAt: number | null;
  departureAt: number | null;
  scheduleRelationship: string;
  source: "realtime" | "schedule";
  pickupType: number;
  dropOffType: number;
}

export interface ShuttleUpcoming {
  networkVersion: string;
  realtimeStatus: ShuttleLive["status"];
  visits: ShuttleUpcomingVisit[];
}

const startSeconds = (time: string) =>
  time.split(":").reduce((total, part) => total * 60 + Number(part), 0);

function inferServiceDate(network: ShuttleNetwork, trip: ShuttleTrip, update: ShuttleTripUpdate) {
  if (update.serviceDate) return update.serviceDate;
  // TripShot omits the date on some fixed trips. Infer it from an absolute stop prediction
  // and that stop's static time, not the date the feed was fetched.
  if (trip.frequencies.length) return null;
  for (const entry of update.visits) {
    const visit = trip.visits.find(({ sequence }) => sequence === entry.sequence);
    if (!visit) continue;
    const eventAt = entry.arrivalAt ?? entry.departureAt;
    const scheduled = entry.arrivalAt !== null ? visit.arrivalSeconds : visit.departureSeconds;
    if (eventAt === null || scheduled === null) continue;
    const guess = localShuttleDate(eventAt - scheduled * 1000, network.timezone);
    const candidates = [-1, 0, 1]
      .map((offset) => addDays(guess, offset))
      .filter(
        (date) =>
          hasService(network, trip.serviceId, date) &&
          Math.abs(serviceDayStart(date, network.timezone) + scheduled * 1000 - eventAt) <
            6 * 3600_000,
      );
    if (candidates.length === 1) return candidates[0] ?? null;
  }
  return null;
}

const visitTime = (visit: ShuttleUpcomingVisit) =>
  Math.max(visit.arrivalAt ?? 0, visit.departureAt ?? 0);

export function upcomingShuttleVisits(
  network: ShuttleNetwork,
  live: ShuttleLive,
  stopId: string,
  routeIds: ReadonlySet<string>,
  now: number,
): ShuttleUpcoming {
  const result: ShuttleUpcoming = {
    networkVersion: network.version,
    realtimeStatus: live.status,
    visits: [],
  };
  const today = localShuttleDate(now, network.timezone);
  const horizon = now + dayMs;
  const lastDay = localShuttleDate(horizon, network.timezone);
  for (const trip of network.trips) {
    if (!routeIds.has(trip.routeId)) continue;
    const visits = trip.visits.filter((visit) => visit.stopId === stopId);
    if (!visits.length) continue;
    const updatesByDate = new Map<string, Map<number | null, ShuttleTripUpdate>>();
    for (const update of live.trips) {
      if (update.tripId !== trip.id) continue;
      if (
        !["SCHEDULED", "UNSCHEDULED", "CANCELED", "DELETED"].includes(update.scheduleRelationship)
      ) {
        continue;
      }
      const date = inferServiceDate(network, trip, update);
      if (!date) continue;
      const start =
        trip.frequencies.length && update.startTime ? startSeconds(update.startTime) : null;
      const updates = updatesByDate.get(date) ?? new Map<number | null, ShuttleTripUpdate>();
      const previous = updates.get(start);
      if (!previous || update.updatedAt >= previous.updatedAt) updates.set(start, update);
      updatesByDate.set(date, updates);
    }
    const first = firstDeparture(trip);
    for (let date = addDays(today, -2); date <= lastDay; date = addDays(date, 1)) {
      if (!hasService(network, trip.serviceId, date)) continue;
      const midnight = serviceDayStart(date, network.timezone);
      const updates = updatesByDate.get(date);
      const starts = new Set<number | null>();
      if (!trip.frequencies.length) starts.add(null);
      for (const key of updates?.keys() ?? []) starts.add(key);
      for (const window of trip.frequencies) {
        if (!window.exact || first === null) continue;
        for (const visit of visits) {
          const offset =
            Math.max(visit.arrivalSeconds ?? -Infinity, visit.departureSeconds ?? -Infinity) -
            first;
          if (!Number.isFinite(offset)) continue;
          const min = (now - midnight) / 1000 - offset;
          const max = (horizon - midnight) / 1000 - offset;
          const index = Math.max(0, Math.ceil((min - window.startSeconds) / window.headwaySeconds));
          // Starts with live updates are already included. Beyond the first 40
          // unmodified departures this window cannot contribute to the result.
          let remaining = 40 + (updates?.size ?? 0);
          for (
            let start = window.startSeconds + index * window.headwaySeconds;
            remaining > 0 && start < window.endSeconds && start <= max;
            start += window.headwaySeconds, remaining -= 1
          )
            starts.add(start);
        }
      }
      for (const start of starts) {
        const update = updates?.get(start);
        if (update && ["CANCELED", "DELETED"].includes(update.scheduleRelationship)) continue;
        const exact =
          start === null ||
          trip.frequencies.some(
            (window) =>
              window.exact &&
              start >= window.startSeconds &&
              start < window.endSeconds &&
              (start - window.startSeconds) % window.headwaySeconds === 0,
          );
        const scheduledAt = (seconds: number | null) =>
          seconds === null || !exact
            ? null
            : midnight + (seconds + (start === null ? 0 : start - (first ?? start))) * 1000;
        for (const visit of visits) {
          const entry = update?.visits.find(({ sequence }) => sequence === visit.sequence);
          const scheduledArrival = scheduledAt(visit.arrivalSeconds);
          const scheduledDeparture = scheduledAt(visit.departureSeconds);
          const sameScheduledTime =
            visit.arrivalSeconds !== null && visit.arrivalSeconds === visit.departureSeconds;
          const arrivalAt =
            entry?.arrivalAt ?? (sameScheduledTime ? entry?.departureAt : null) ?? scheduledArrival;
          const departureAt =
            entry?.departureAt ??
            (sameScheduledTime ? entry?.arrivalAt : null) ??
            scheduledDeparture;
          const upcoming: ShuttleUpcomingVisit = {
            routeId: trip.routeId,
            tripId: trip.id,
            sequence: visit.sequence,
            arrivalAt,
            departureAt,
            scheduleRelationship: entry?.scheduleRelationship ?? "SCHEDULED",
            source:
              entry?.arrivalAt != null ||
              entry?.departureAt != null ||
              entry?.scheduleRelationship === "SKIPPED"
                ? "realtime"
                : "schedule",
            pickupType: visit.pickupType,
            dropOffType: visit.dropOffType,
          };
          const when = visitTime(upcoming);
          if (when >= now && when <= horizon) result.visits.push(upcoming);
        }
      }
    }
  }
  result.visits.sort((a, b) => visitTime(a) - visitTime(b));
  result.visits = result.visits.slice(0, 40);
  return result;
}
