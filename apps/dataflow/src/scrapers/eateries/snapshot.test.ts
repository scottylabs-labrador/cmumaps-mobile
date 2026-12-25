import { expect, test, vi } from "vite-plus/test";
import type { ScrapedEatery } from "../../schemas/eateries.ts";
import { buildEateryRows } from "../../deserializer/eateries.ts";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { publishEateries } from "./snapshot.ts";

const listing: ScrapedEatery = {
  conceptId: 1,
  name: "Test Cafe",
  location: "Test Hall",
  description: null,
  imageUrl: null,
  menuUrl: null,
  schedule: { "2026-12-20": [] },
};
const now = new Date("2026-12-20T05:00:00Z");

function memoryStore() {
  const stored = new Map<string, string>();
  return {
    writeJson: vi.fn(async (key: string, body: string) => {
      stored.set(key, body);
    }),
    readBytes: vi.fn(async (key: string) => new TextEncoder().encode(stored.get(key) ?? "")),
  };
}

test("publishes one minified, timestamped S3 object after the scrape completes", async () => {
  const store = memoryStore();
  await expect(publishEateries(store, async () => [listing], now)).resolves.toBe(1);
  expect(store.writeJson).toHaveBeenCalledExactlyOnceWith(
    "eateries.json",
    JSON.stringify({ scrapedAt: now.toISOString(), listings: [listing] }),
  );
  expect(store.readBytes).toHaveBeenCalledExactlyOnceWith("eateries.json");
});

test("does not replace the prior snapshot on an empty, duplicate, or failed scrape", async () => {
  const store = memoryStore();
  await expect(publishEateries(store, async () => [], now)).rejects.toThrow();
  await expect(publishEateries(store, async () => [listing, listing], now)).rejects.toThrow();
  await expect(
    publishEateries(
      store,
      async () => {
        throw new Error("Dining unavailable");
      },
      now,
    ),
  ).rejects.toThrow("Dining unavailable");
  expect(store.writeJson).not.toHaveBeenCalled();
});

test("rejects a schedule with no published dates or an invalid date key", async () => {
  const store = memoryStore();
  await expect(
    publishEateries(store, async () => [{ ...listing, schedule: {} }], now),
  ).rejects.toThrow();
  await expect(
    publishEateries(store, async () => [{ ...listing, schedule: { "2026-02-30": [] } }], now),
  ).rejects.toThrow();
  expect(store.writeJson).not.toHaveBeenCalled();
});

test("derives coverage and merges touching intervals at import without filling gaps", () => {
  const midnight = Date.parse("2026-12-21T05:00:00Z");
  const nextMidnight = midnight + 86_400_000;
  const snapshot = {
    scrapedAt: now.toISOString(),
    listings: [
      {
        ...listing,
        schedule: {
          "2026-12-20": [{ start: now.valueOf(), end: midnight }],
          "2026-12-21": [{ start: midnight, end: nextMidnight }],
          "2026-12-23": [],
        },
      },
    ],
  };
  const { rows } = buildEateryRows(
    snapshot,
    [],
    new Map([[1, { outside: { latitude: 40.44, longitude: -79.94 } }]]),
  );
  expect(rows).toMatchObject([
    {
      hours: [{ start: now.valueOf(), end: nextMidnight }],
      publishedScheduleDates: ["2026-12-20", "2026-12-21", "2026-12-23"],
    },
  ]);
});

test("uses the incoming floorplan, saves valid targets, and reports omissions", () => {
  const outdoor = { latitude: 40.44, longitude: -79.94 };
  const snapshot = {
    scrapedAt: now.toISOString(),
    listings: [
      listing,
      { ...listing, conceptId: 2, menuUrl: "https://example.com/published" },
      { ...listing, conceptId: 3 },
      { ...listing, conceptId: 4 },
    ],
  };
  const room = { buildingCode: "TEST", floorLevel: "2", name: "101" };
  const targets = new Map([
    [1, { buildingCode: room.buildingCode, floorLevel: room.floorLevel, room: room.name }],
    [2, { outside: outdoor }],
    [3, { buildingCode: room.buildingCode, floorLevel: "1", room: room.name }],
  ]);
  const result = buildEateryRows(snapshot, [room], targets);
  expect(result.rows).toMatchObject([
    { conceptId: 1, roomName: "101", scrapedAt: now, menuUrl: null },
    { conceptId: 2, ...outdoor, menuUrl: "https://example.com/published" },
  ]);
  expect(result.omitted).toEqual([
    "3 (Test Cafe): no Room for TEST 1 / 101",
    "4 (Test Cafe): no map target",
  ]);
  expect(() => buildEateryRows(snapshot, [], new Map())).toThrow(
    "No eateries have valid map targets",
  );
});
