import { z } from "zod";

export const SHUTTLES_KEY = "shuttles.json";

const id = z.string().min(1);
const integer = z
  .string()
  .regex(/^\d+$/)
  .refine((value) => Number.isSafeInteger(Number(value)));
const time = z.string().regex(/^\d{2,}:[0-5]\d:[0-5]\d$/);
const flag = z.enum(["0", "1"]);
const visitRule = z.enum(["", "0", "1", "2", "3"]).optional();
const coordinate = (limit: number) =>
  z
    .string()
    .regex(/^-?\d+(?:\.\d+)?$/)
    .refine((value) => Math.abs(Number(value)) <= limit);

// Keep original CSV values and extra columns in the snapshot.
const row = <T extends z.ZodRawShape>(shape: T) => z.object(shape).catchall(z.string());
const date = z
  .string()
  .regex(/^\d{8}$/)
  .refine(
    (value) =>
      z.iso.date().safeParse(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}`).success,
  );
const seconds = (value: string) =>
  value.split(":").reduce((total, part) => total * 60 + Number(part), 0);

export const shuttleStaticSchema = z
  .object({
    agency: z
      .array(
        row({
          agency_name: id,
          agency_timezone: id.refine((value) => {
            try {
              new Intl.DateTimeFormat("en", { timeZone: value });
              return true;
            } catch {
              return false;
            }
          }, "Invalid agency timezone"),
        }),
      )
      .min(1),
    routes: z
      .array(
        row({
          route_id: id,
          route_short_name: z.string().optional(),
          route_long_name: z.string().optional(),
        }).refine(
          (value) => Boolean(value.route_short_name?.trim() || value.route_long_name?.trim()),
          "Expected a route name",
        ),
      )
      .min(1),
    stops: z
      .array(
        row({ stop_id: id, stop_name: id, stop_lat: coordinate(90), stop_lon: coordinate(180) }),
      )
      .min(1),
    trips: z.array(row({ trip_id: id, route_id: id, service_id: id, shape_id: id })).min(1),
    stop_times: z
      .array(
        row({
          trip_id: id,
          stop_id: id,
          stop_sequence: integer,
          arrival_time: z.union([time, z.literal("")]),
          departure_time: z.union([time, z.literal("")]),
          pickup_type: visitRule,
          drop_off_type: visitRule,
        }),
      )
      .min(1),
    calendar: z
      .array(
        row({
          service_id: id,
          monday: flag,
          tuesday: flag,
          wednesday: flag,
          thursday: flag,
          friday: flag,
          saturday: flag,
          sunday: flag,
          start_date: date,
          end_date: date,
        }).refine(
          ({ start_date, end_date }) => start_date <= end_date,
          "Invalid service date range",
        ),
      )
      .optional(),
    calendar_dates: z
      .array(row({ service_id: id, date, exception_type: z.enum(["1", "2"]) }))
      .optional(),
    shapes: z
      .array(
        row({
          shape_id: id,
          shape_pt_sequence: integer,
          shape_pt_lat: coordinate(90),
          shape_pt_lon: coordinate(180),
        }),
      )
      .min(1),
    frequencies: z
      .array(
        row({
          trip_id: id,
          start_time: time,
          end_time: time,
          headway_secs: integer.refine((value) => Number(value) > 0, "Expected a positive headway"),
          exact_times: z.enum(["", "0", "1"]).optional(),
        }).refine(
          ({ start_time, end_time }) => seconds(start_time) < seconds(end_time),
          "Invalid frequency window",
        ),
      )
      .optional(),
    feed_info: z
      .array(row({ feed_publisher_name: id, feed_publisher_url: id, feed_lang: id }))
      .optional(),
  })
  .catchall(z.array(row({})))
  .superRefine((feed, ctx) => {
    const issue = (table: string, index: number, message: string) =>
      ctx.addIssue({ code: "custom", path: [table, index], message });
    const unique = <T>(table: string, rows: readonly T[], key: (item: T) => string) => {
      const keys = new Set<string>();
      rows.forEach((item, index) => {
        const value = key(item);
        if (keys.has(value)) issue(table, index, "Duplicate key");
        keys.add(value);
      });
      return keys;
    };
    const routes = unique("routes", feed.routes, (item) => item.route_id);
    const stops = unique("stops", feed.stops, (item) => item.stop_id);
    const trips = unique("trips", feed.trips, (item) => item.trip_id);
    const services = unique("calendar", feed.calendar ?? [], (item) => item.service_id);
    const shapeCounts = new Map<string, number>();
    const tripsWithStops = new Set<string>();
    unique("calendar_dates", feed.calendar_dates ?? [], (item) =>
      JSON.stringify([item.service_id, item.date]),
    );
    unique("shapes", feed.shapes, (item) =>
      JSON.stringify([item.shape_id, Number(item.shape_pt_sequence)]),
    );
    unique("stop_times", feed.stop_times, (item) =>
      JSON.stringify([item.trip_id, Number(item.stop_sequence)]),
    );
    unique("frequencies", feed.frequencies ?? [], (item) =>
      JSON.stringify([item.trip_id, seconds(item.start_time)]),
    );
    for (const item of feed.calendar_dates ?? []) {
      if (item.exception_type === "1") services.add(item.service_id);
    }
    for (const item of feed.shapes) {
      shapeCounts.set(item.shape_id, (shapeCounts.get(item.shape_id) ?? 0) + 1);
    }
    feed.stop_times.forEach((item, index) => {
      if (!trips.has(item.trip_id)) issue("stop_times", index, "Unknown trip_id");
      if (!stops.has(item.stop_id)) issue("stop_times", index, "Unknown stop_id");
      tripsWithStops.add(item.trip_id);
    });
    feed.trips.forEach((item, index) => {
      if (!routes.has(item.route_id)) issue("trips", index, "Unknown route_id");
      if (!services.has(item.service_id)) issue("trips", index, "Unknown service_id");
      if ((shapeCounts.get(item.shape_id) ?? 0) < 2)
        issue("trips", index, "Expected a shape with at least two points");
      if (!tripsWithStops.has(item.trip_id)) issue("trips", index, "Missing stop visits");
    });
    feed.frequencies?.forEach((item, index) => {
      if (!trips.has(item.trip_id)) issue("frequencies", index, "Unknown trip_id");
    });
  });

export type ShuttleStaticFeed = z.infer<typeof shuttleStaticSchema>;
