import { rejects } from "node:assert/strict";
import { describe, expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { fetchShuttleStaticZip, publishShuttles } from "./snapshot.ts";
import { parseShuttleStaticFeed } from "./staticFeed.ts";

const tables = {
  agency: "agency_name,agency_timezone\nCMU,America/New_York\n",
  routes: "\uFEFFroute_id,route_short_name,route_color\nr,A Route,0000A0\n",
  stops:
    'stop_id,stop_name,stop_lat,stop_lon,stop_desc\ns,"Campus, North",40,-79,"Line one\nLine two"\n',
  trips: "trip_id,route_id,service_id,shape_id\nt,r,weekday,shape\n",
  stop_times:
    "trip_id,stop_id,stop_sequence,arrival_time,departure_time,pickup_type,drop_off_type\n" +
    "t,s,1,24:00:00,24:00:00,1,3\nt,s,2,24:15:00,24:16:00,0,0\n",
  calendar:
    "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
    "weekday,1,1,1,1,1,0,0,20260101,20261231\n",
  calendar_dates: "service_id,date,exception_type\nweekday,20261224,2\n",
  shapes:
    "shape_id,shape_pt_sequence,shape_pt_lat,shape_pt_lon,shape_dist_traveled\n" +
    "shape,0,40,-79,0.0\nshape,1,40.1,-79.1,123.45\n",
  frequencies: "trip_id,start_time,end_time,headway_secs,exact_times\nt,24:00:00,25:00:00,1800,1\n",
  feed_info:
    "feed_publisher_name,feed_publisher_url,feed_lang\nTripShot,https://tripshot.com/,en\n",
};

const archive = (overrides: Record<string, string | null> = {}) =>
  zipSync(
    Object.fromEntries(
      Object.entries({ ...tables, ...overrides }).flatMap(([name, csv]) =>
        csv === null ? [] : [[`${name}.txt`, strToU8(csv)]],
      ),
    ),
  );

describe("parseShuttleStaticFeed", () => {
  test("preserves CSV strings, quoted stops, repeated stops and optional tables", () => {
    const feed = parseShuttleStaticFeed(archive({ additional: "new_field\nvalue\n" }));
    expect(feed.routes[0]?.["route_color"]).toBe("0000A0");
    expect(feed.stops[0]).toMatchObject({
      stop_name: "Campus, North",
      stop_desc: "Line one\nLine two",
    });
    expect(feed.stop_times).toMatchObject([
      { stop_id: "s", stop_sequence: "1", pickup_type: "1", drop_off_type: "3" },
      { stop_id: "s", stop_sequence: "2", arrival_time: "24:15:00", departure_time: "24:16:00" },
    ]);
    expect(feed.calendar_dates?.[0]?.exception_type).toBe("2");
    expect(feed.frequencies?.[0]?.headway_secs).toBe("1800");
    expect(feed.shapes[1]?.["shape_dist_traveled"]).toBe("123.45");
    expect(feed["additional"]).toEqual([{ new_field: "value" }]);
  });

  test("accepts exception-only service and trips without frequency windows", () => {
    const feed = parseShuttleStaticFeed(
      archive({
        calendar: null,
        calendar_dates: tables.calendar_dates.replace("20261224,2", "20261224,1"),
        frequencies: null,
      }),
    );
    expect(feed.calendar).toBeUndefined();
    expect(feed.frequencies).toBeUndefined();
  });

  test.each([
    ["unknown route", { trips: tables.trips.replace("t,r,", "t,missing,") }, "Unknown route_id"],
    [
      "unknown stop",
      { stop_times: tables.stop_times.replace("t,s,1", "t,missing,1") },
      "Unknown stop_id",
    ],
    ["unknown service", { calendar: null }, "Unknown service_id"],
    [
      "unknown shape",
      { trips: tables.trips.replace("weekday,shape", "weekday,missing") },
      "at least two points",
    ],
    [
      "unknown frequency trip",
      { frequencies: tables.frequencies.replace("\nt,", "\nmissing,") },
      "Unknown trip_id",
    ],
    [
      "numeric duplicate stop sequence",
      { stop_times: tables.stop_times.replace("t,s,2", "t,s,01") },
      "Duplicate key",
    ],
    [
      "invalid frequency window",
      { frequencies: tables.frequencies.replace("25:00:00", "23:00:00") },
      "Invalid frequency window",
    ],
    [
      "invalid calendar date",
      { calendar_dates: tables.calendar_dates.replace("20261224", "20260230") },
      "calendar_dates",
    ],
    [
      "invalid pickup rule",
      { stop_times: tables.stop_times.replace(",1,3", ",9,3") },
      "pickup_type",
    ],
    ["missing required table", { stops: null }, "stops"],
    [
      "malformed CSV",
      { stops: 'stop_id,stop_name\ns,"unfinished\n' },
      "Cannot parse GTFS table stops.txt",
    ],
    ["duplicate headers", { stops: "stop_id,stop_id\ns,t\n" }, "Cannot parse GTFS table stops.txt"],
  ] as const)("rejects %s", (_name, overrides, reason) => {
    expect(() => parseShuttleStaticFeed(archive(overrides))).toThrow(reason);
  });
});

describe("publishShuttles", () => {
  const store = (initial = "") => {
    let body = initial;
    const operations: string[] = [];
    return {
      operations,
      body: () => body,
      writeJson: async (key: string, value: string) => {
        operations.push(`write ${key}`);
        body = value;
        return strToU8(value).byteLength;
      },
      readBytes: async (key: string) => {
        operations.push(`read ${key}`);
        return strToU8(body);
      },
    };
  };

  test("writes one minified snapshot and verifies the uploaded bytes", async () => {
    const target = store();
    const zip = archive();
    expect(await publishShuttles(target, async () => zip)).toEqual({ routes: 1, stops: 1 });
    expect(target.operations).toEqual(["write shuttles.json", "read shuttles.json"]);
    expect(target.body()).toBe(JSON.stringify(parseShuttleStaticFeed(zip)));
  });

  test("does not replace the last good snapshot when the download or validation fails", async () => {
    const target = store("last good snapshot");
    await rejects(
      publishShuttles(target, async () => archive({ stops: null })),
      /stops/,
    );
    await rejects(
      publishShuttles(target, async () => {
        throw new Error("Feed unavailable");
      }),
      /Feed unavailable/,
    );
    expect(target.operations).toEqual([]);
    expect(target.body()).toBe("last good snapshot");
  });

  test("rejects read-back mismatches", async () => {
    const target = { ...store(), readBytes: async () => strToU8("different snapshot") };
    await rejects(
      publishShuttles(target, async () => archive()),
      /Read-back verification failed/,
    );
  });
});

describe("fetchShuttleStaticZip", () => {
  test("rejects an HTTP failure", async () => {
    await rejects(
      fetchShuttleStaticZip(async () => new Response("unavailable", { status: 503 })),
      /HTTP 503/,
    );
  });

  test("rejects a download beyond the size limit", async () => {
    await rejects(
      fetchShuttleStaticZip(async () => new Response(new Uint8Array(16 * 1024 * 1024 + 1))),
      /exceeds the download limit/,
    );
  });
});
