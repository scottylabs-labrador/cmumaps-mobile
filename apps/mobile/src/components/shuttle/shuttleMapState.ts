import type { components } from "../../../../server/build/swagger";

type ShuttleNetwork = components["schemas"]["ShuttleNetwork"];
type Trip = ShuttleNetwork["trips"][number];
type Vehicle = components["schemas"]["ShuttleVehicle"];
type Frequency = Trip["frequencies"][number];

const dayMs = 86_400_000;
const daySeconds = dayMs / 1000;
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
  const parts = Object.fromEntries(
    formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts["year"]}-${parts["month"]}-${parts["day"]}`,
    time: `${parts["hour"]}:${parts["minute"]}:${parts["second"]}`,
  };
}

function serviceDayStart(midnightUtc: number, timezone: string) {
  // GTFS measures from local noon minus 12 elapsed hours. The Pittsburgh
  // offset at 12:00 UTC is also the offset at local noon, even on DST days.
  const noonUtc = midnightUtc + dayMs / 2;
  const local = localParts(noonUtc, timezone);
  return midnightUtc + (noonUtc - Date.parse(`${local.date}T${local.time}Z`));
}

function tripSpan(trip: Trip) {
  const firstVisit = trip.visits.find(
    ({ arrivalSeconds, departureSeconds }) => arrivalSeconds !== null || departureSeconds !== null,
  );
  const start = firstVisit?.departureSeconds ?? firstVisit?.arrivalSeconds;
  if (start == null || !Number.isFinite(start)) return null;
  const end = trip.visits.reduce(
    (latest, { arrivalSeconds, departureSeconds }) =>
      Math.max(latest, arrivalSeconds ?? -Infinity, departureSeconds ?? -Infinity),
    start,
  );
  return Number.isFinite(end) ? { start, end } : null;
}

function latestExactDeparture({ startSeconds, endSeconds, headwaySeconds }: Frequency) {
  return (
    startSeconds + (Math.ceil((endSeconds - startSeconds) / headwaySeconds) - 1) * headwaySeconds
  );
}

function inFrequencyTrip(window: Frequency, elapsed: number, duration: number) {
  if (elapsed < window.startSeconds) return false;
  if (!window.exact) return elapsed < window.endSeconds + duration;

  const departure =
    window.startSeconds +
    Math.floor((elapsed - window.startSeconds) / window.headwaySeconds) * window.headwaySeconds;
  return elapsed <= Math.min(departure, latestExactDeparture(window)) + duration;
}

export function isLastKnownVehicle(vehicle: Vehicle, now: number) {
  return (
    vehicle.lastKnown === true ||
    !Number.isFinite(vehicle.updatedAt) ||
    now - vehicle.updatedAt > 90_000 ||
    vehicle.updatedAt - now > 30_000
  );
}

export function indexShuttleMap(network: ShuttleNetwork) {
  const routes = new Map(network.routes.map((route) => [route.id, route]));
  const shapes = new Map(network.shapes.map((shape) => [shape.id, shape.points]));
  const trips = new Map<
    string,
    {
      shapeIds: Set<string>;
      stopIds: Set<string>;
      spans: { trip: Trip; start: number; end: number; latest: number }[];
    }
  >();
  const calendar = new Map(network.calendar.map((row) => [row.serviceId, row]));
  const exceptions = new Map(
    network.exceptions.map((row) => [`${row.date}:${row.serviceId}`, row.added]),
  );

  for (const trip of network.trips) {
    const route = trips.get(trip.routeId) ?? {
      shapeIds: new Set<string>(),
      stopIds: new Set<string>(),
      spans: [],
    };
    route.shapeIds.add(trip.shapeId);
    for (const visit of trip.visits) route.stopIds.add(visit.stopId);
    const span = tripSpan(trip);
    if (span) {
      const latest = trip.frequencies.reduce(
        (latest, window) => {
          const departure = window.exact ? latestExactDeparture(window) : window.endSeconds;
          return Math.max(latest, departure + (span.end - span.start));
        },
        trip.frequencies.length ? -Infinity : span.end,
      );
      if (Number.isFinite(latest)) route.spans.push({ trip, ...span, latest });
    }
    trips.set(trip.routeId, route);
  }
  return { network, routes, shapes, trips, calendar, exceptions };
}

type ShuttleMapIndex = ReturnType<typeof indexShuttleMap>;

export function activeShuttleRoutes(
  index: ShuttleMapIndex,
  routeIds: readonly string[],
  vehicles: readonly Vehicle[],
  now: number,
) {
  const active = new Set(
    vehicles
      .filter((vehicle) => routeIds.includes(vehicle.routeId) && !isLastKnownVehicle(vehicle, now))
      .map(({ routeId }) => routeId),
  );
  const { timezone } = index.network;
  const today = Date.parse(`${localParts(now, timezone).date}T00:00:00Z`);
  const days = new Map<number, { date: string; elapsed: number; weekday: number }>();

  function day(offset: number) {
    let result = days.get(offset);
    if (!result) {
      const utc = new Date(today + offset * dayMs);
      const date = utc.toISOString().slice(0, 10);
      result = {
        date,
        elapsed: (now - serviceDayStart(utc.getTime(), timezone)) / 1000,
        weekday: utc.getUTCDay() || 7,
      };
      days.set(offset, result);
    }
    return result;
  }

  for (const routeId of routeIds) {
    if (active.has(routeId)) continue;
    const route = index.trips.get(routeId);
    if (!route) continue;
    for (const { trip, start, end, latest } of route.spans) {
      const duration = end - start;
      const calendar = index.calendar.get(trip.serviceId);
      // Include the next service date for the spring DST transition, when
      // GTFS's service-day origin can precede local midnight.
      for (let offset = 1; offset >= -Math.ceil(latest / daySeconds); offset--) {
        const { date, elapsed, weekday } = day(offset);
        if (elapsed < 0 || elapsed > latest) continue;
        const running =
          index.exceptions.get(`${date}:${trip.serviceId}`) ??
          (calendar &&
            date >= calendar.startDate &&
            date <= calendar.endDate &&
            calendar.weekdays.includes(weekday));
        if (!running) continue;
        if (
          trip.frequencies.length
            ? trip.frequencies.some((window) => inFrequencyTrip(window, elapsed, duration))
            : elapsed >= start && elapsed <= end
        ) {
          active.add(routeId);
          break;
        }
      }
      if (active.has(routeId)) break;
    }
  }
  return active;
}
