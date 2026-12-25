import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { SPACES_PATH } from "./browser.ts";
import { calendarPath, groupReservations, refresh25Live, refreshRooms } from "./snapshot.ts";

const mapTarget = { buildingCode: "BH", floorLevel: "A", roomId: "A53" };
const fields = {
  space_name: "BH A53",
  formal_name: "Baker Hall A53",
  max_capacity: 65,
  partition_id: 1,
  partition_name: "Baker Hall",
  waitlist: "request",
  always_shared: "F",
  category: [],
  feature: [],
  layout: [],
};
const previous = {
  "44": { ...fields, mapTarget, building_name: "Old" },
  "45": { ...fields, mapTarget },
};
const source = {
  spaces: {
    space: [
      { ...fields, space_id: 44, max_capacity: 70, favorite: "F" },
      { ...fields, space_id: 46 },
    ],
  },
};
const pubdate = "2026-12-21T00:00:00-05:00";
const row = {
  reservation_id: 12,
  reservation_start_dt: "2026-12-22T00:00:00-05:00",
  reservation_end_dt: "2026-12-22T01:00:00-05:00",
  spaces: { space_id: 44, custom: { nil: true } },
  event: { event_id: 22, event_title: { nil: true } },
  editor_metadata: "",
};
const unmappedRow = { ...row, spaces: { ...row.spaces, space_id: 46 } };
const sourceRow = { ...row, spaces: { ...row.spaces, space_favorite: "F" } };
const calendar = (rows?: unknown) => ({
  space_reservations: {
    engine: "accl",
    pubdate,
    ...(rows === undefined ? {} : { space_reservation: rows }),
  },
});

test("requests the Pittsburgh Monday through next Sunday across UTC midnight and DST", () => {
  expect(calendarPath(new Date("2026-12-21T03:00:00Z"))).toContain(
    "start_dt=2026-12-14&end_dt=2026-12-27",
  );
  expect(calendarPath(new Date("2026-12-21T05:00:00Z"))).toContain(
    "start_dt=2026-12-21&end_dt=2027-01-03",
  );
  expect(calendarPath(new Date("2026-03-08T22:00:00Z"))).toContain(
    "start_dt=2026-03-02&end_dt=2026-03-15",
  );
});

test("refreshes source fields, preserves mappings, prunes absent IDs, and reports new IDs", () => {
  expect(refreshRooms(previous, source)).toEqual({
    rooms: { "44": { ...fields, mapTarget, max_capacity: 70 } },
    unmapped: [46],
  });
  expect(() => refreshRooms(previous, { spaces: { space: [] } })).toThrow("empty space data");
  expect(() => refreshRooms(previous, { spaces: { ...source.spaces, count: 3 } })).toThrow(
    "incomplete",
  );
});

test("drops space_favorite and preserves other fields, shared IDs, and unmapped spaces", () => {
  expect(groupReservations(calendar([sourceRow, unmappedRow]))).toEqual({
    count: 2,
    reservations: { "44": [row], "46": [unmappedRow] },
  });
  expect(groupReservations(calendar())).toEqual({ count: 0, reservations: {} });
  expect(groupReservations(calendar([]))).toEqual({ count: 0, reservations: {} });
  expect(() => groupReservations({ space_reservations: {} })).toThrow("unrecognized");
  expect(() => groupReservations(calendar(null))).toThrow("unrecognized");
});

function dependencies(response: unknown) {
  const read = vi.fn(async (path: string) => (path === SPACES_PATH ? source : response));
  const stored = new Map<string, string>();
  return {
    read,
    withSession: <T>(callback: (endpoint: typeof read) => Promise<T>) => callback(read),
    readJson: vi.fn(async () => previous),
    writeJson: vi.fn(async (key: string, body: string) => {
      stored.set(key, body);
    }),
    readBytes: vi.fn(async (key: string) => new TextEncoder().encode(stored.get(key) ?? "")),
    warnUnmapped: vi.fn(async (_ids: number[]) => {}),
  };
}

test("publishes both minified objects even when notifying Slack fails", async () => {
  const deps = dependencies(calendar([sourceRow, unmappedRow]));
  deps.warnUnmapped.mockRejectedValueOnce(new Error("Slack unavailable"));
  await expect(refresh25Live(deps, new Date(pubdate))).resolves.toEqual({
    roomCount: 1,
    reservationCount: 2,
  });
  expect(deps.warnUnmapped).toHaveBeenCalledExactlyOnceWith([46]);
  expect(deps.read.mock.calls.map(([path]) => path)).toEqual([
    SPACES_PATH,
    calendarPath(new Date(pubdate)),
  ]);
  expect(deps.writeJson.mock.calls).toEqual([
    ["25live-rooms.json", JSON.stringify(refreshRooms(previous, source).rooms)],
    ["reservations.json", JSON.stringify({ "44": [row], "46": [unmappedRow] })],
  ]);
  expect(deps.readBytes.mock.calls).toEqual([["25live-rooms.json"], ["reservations.json"]]);
});

test("reports a partial publish when the reservations read-back differs", async () => {
  const deps = dependencies(calendar([sourceRow]));
  deps.readBytes.mockImplementation(async (key: string) =>
    new TextEncoder().encode(
      key === "reservations.json" ? "{}" : (deps.writeJson.mock.calls[0]?.[1] ?? ""),
    ),
  );
  await expect(refresh25Live(deps, new Date(pubdate))).rejects.toThrow(
    "Published 25live-rooms.json, but could not publish reservations.json to S3.",
  );
});

test("does not start either write unless the calendar and session are valid", async () => {
  const invalid = dependencies({});
  await expect(refresh25Live(invalid, new Date(pubdate))).rejects.toThrow("unrecognized");
  expect(invalid.writeJson).not.toHaveBeenCalled();

  const expired = dependencies(calendar());
  expired.withSession = async (callback) => {
    await callback(expired.read);
    throw new Error("Session expired");
  };
  await expect(refresh25Live(expired, new Date(pubdate))).rejects.toThrow("Session expired");
  expect(expired.writeJson).not.toHaveBeenCalled();
});
