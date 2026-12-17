import { expect, test, vi } from "vite-plus/test";
import type { Document, SearchIndex } from "../utils/search/types.ts";

// Noon on Wednesday, December 16, 2026 in Pittsburgh.
const NOW = Date.parse("2026-12-16T12:00:00-05:00");
const at = (time: string) => Date.parse(`2026-12-16T${time}:00-05:00`);

vi.mock("./eateryCache.ts", async () => {
  const { eateryToDocument } = await import("../utils/search/eateries.ts");
  const index: SearchIndex = {};
  const documents: Record<string, Document> = {};
  const add = (key: string, doc: Document, terms: string[]) => {
    documents[key] = doc;
    for (const term of new Set(terms)) {
      (index[term] ??= []).push([key, terms.filter((value) => value === term).length]);
    }
  };
  const time = (value: string) => Date.parse(`2026-12-16T${value}:00-05:00`);
  const today = ["2026-12-16"];

  const base = {
    imageUrl: null,
    menuUrl: null,
    description: null,
    scrapedAt: new Date(0),
    buildingCode: null,
    roomName: null,
    room: null,
    node: { latitude: 40.44, longitude: -79.94 },
  };
  for (const [conceptId, name, hours, publishedScheduleDates] of [
    [1, "Hunan Express", [{ start: time("09:00"), end: time("18:00") }], today],
    [2, "Hunan Garden", [{ start: time("09:00"), end: time("15:00") }], today],
    [3, "Tartan Cafe", [{ start: time("17:00"), end: time("20:00") }], today],
    [4, "Hunan Noodle", [], today],
    [5, "Hunan Bistro", [], []],
    [6, "Hunan Cafe", [{ start: time("14:00"), end: time("16:00") }], today],
    [7, "Hunan", [], today],
  ] as const) {
    const result = eateryToDocument({
      ...base,
      conceptId,
      name,
      location: "Campus",
      nodeId: `outside-${conceptId}`,
      hours: hours.map((interval) => ({ ...interval })),
      publishedScheduleDates: [...publishedScheduleDates],
    });
    if (!result) throw new Error("fixture failed");
    add(`eatery:${conceptId}`, result.doc, result.terms);
  }
  const avgDl =
    Object.values(documents).reduce((sum, doc) => sum + doc.numTerms, 0) /
    Object.keys(documents).length;
  return { eateryCache: { get: async () => ({ documents, index, avgDl }) } };
});

// The map corpus holds Rooms and Printers whose names match the Eateries'.
vi.mock("./mapCache.ts", async () => {
  const { parseQuery } = await import("../utils/search/parse.ts");
  const index: SearchIndex = {};
  const documents: Record<string, Document> = {};
  const add = (key: string, doc: Document, terms: string[]) => {
    documents[key] = doc;
    for (const term of new Set(terms)) {
      (index[term] ??= []).push([key, terms.filter((value) => value === term).length]);
    }
  };

  const roomTerms = ["Hunan Hall", "HH 100"].flatMap(parseQuery);
  add(
    "HH-A-HH-100",
    {
      id: "HH-100",
      nameWithSpace: "HH 100",
      fullNameWithSpace: "Hunan Hall 100",
      labelPosition: { latitude: 40.44, longitude: -79.94 },
      type: "room",
      alias: "",
      numTerms: roomTerms.length,
    },
    roomTerms,
  );
  const printerTerms = ["printer", "Hunan Hall"].flatMap(parseQuery);
  add(
    "printer:HH-1",
    {
      id: "HH-1",
      nameWithSpace: "HH 1",
      fullNameWithSpace: "Hunan Hall printer",
      labelPosition: { latitude: 40.44, longitude: -79.94 },
      type: "printer",
      alias: "Printer",
      numTerms: printerTerms.length,
      printer: {
        id: "HH-1",
        buildingCode: "HH",
        floorLevel: "1",
        roomName: null,
        labelPosition: { latitude: 40.44, longitude: -79.94 },
        displayText: "Hunan Hall printer",
        capabilities: {
          blackAndWhite: true,
          color: false,
          duplex: false,
          tabloid: false,
          copyAndScan: false,
        },
        support: [],
        waypoint: "building:HH",
        waypointLabel: "Hunan Hall printer",
      },
    },
    printerTerms,
  );
  const avgDl =
    Object.values(documents).reduce((sum, doc) => sum + doc.numTerms, 0) /
    Object.keys(documents).length;
  return { mapCache: { get: async () => ({ search: { documents, index, avgDl } }) } };
});

import { searchService, type SearchFilters } from "./searchService.ts";

const food = (now = NOW): SearchFilters => ({
  printerOnly: false,
  capabilities: [],
  foodOnly: true,
  now,
});

async function ids(query: string, filters?: SearchFilters) {
  const page = await searchService.searchPage(query, 0, 50, undefined, undefined, filters);
  return page.items.map(({ id, type }) => `${type}:${id}`);
}

async function pagedIds(query: string, filters: SearchFilters, limit: number) {
  const found: string[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page: Awaited<ReturnType<typeof searchService.searchPage>> =
      await searchService.searchPage(query, offset, limit, undefined, undefined, filters);
    found.push(...page.items.map(({ id }) => id));
    offset = page.nextOffset;
  }
  return found;
}

test("regular search leaves Eateries out, since Rooms already carry their names", async () => {
  expect((await ids("hunan")).toSorted()).toEqual(["printer:HH-1", "room:HH-100"]);
  expect(await ids("tartan")).toEqual([]);
  expect(await ids("printer")).toEqual(["printer:HH-1"]);
});

test("Printer Scope never returns Eateries", async () => {
  expect(await ids("hunan", { printerOnly: true, capabilities: [] })).toEqual(["printer:HH-1"]);
});

test("Food Scope returns only Eateries that match the query", async () => {
  expect(await ids("bistro", food())).toEqual(["eatery:5"]);
  expect(await ids("printer", food())).toEqual([]);
  expect(await ids("!!!", food())).toEqual([]);
  expect(await ids("zzzzzz", food())).toEqual([]);
});

test("Food Scope orders matches by availability, then relevance", async () => {
  expect(await pagedIds("hunan", food(), 50)).toEqual([
    "2", // open, closes at 3 p.m.
    "1", // open, closes at 6 p.m.
    "6", // opens at 2 p.m.
    "7", // closed for today, the shortest and so most relevant name
    "4", // closed for today
    "5", // no published schedule
  ]);
});

test("an empty query browses every Eatery in availability order", async () => {
  // Every score is zero, so equal availability falls back to the stable document key.
  const everything = ["2", "1", "6", "3", "4", "7", "5"];
  expect(await pagedIds("", food(), 50)).toEqual(everything);
  expect(await pagedIds("   ", food(), 50)).toEqual(everything);
});

test("results report their availability without changing the cached documents", async () => {
  const page = await searchService.searchPage("hunan", 0, 50, undefined, undefined, food());
  expect(page.evaluatedAt).toBe(NOW);
  expect(page.items.map(({ eatery }) => eatery?.availability?.category)).toEqual([
    "open",
    "open",
    "opensLater",
    "closed",
    "closed",
    "unavailable",
  ]);
  expect(page.items[0]?.eatery?.availability).toEqual({
    category: "open",
    opensAt: null,
    closesAt: at("15:00"),
  });
  const later = await searchService.searchPage(
    "hunan",
    0,
    50,
    undefined,
    undefined,
    food(at("16:30")),
  );
  expect(later.items.map(({ eatery }) => eatery?.availability?.category)).toEqual([
    "open",
    "closed",
    "closed",
    "closed",
    "closed",
    "unavailable",
  ]);
  expect(page.items[0]?.eatery?.availability?.category).toBe("open");
});

test("pages keep one order when the same evaluation time is passed back", async () => {
  const full = await pagedIds("", food(), 50);
  expect(await pagedIds("", food(), 1)).toEqual(full);
  expect(await pagedIds("", food(), 3)).toEqual(full);
  // Eatery 2 closes at 3 p.m. Judging later pages at 3:30 p.m. would reorder the list and
  // could repeat or skip results at a page boundary.
  const first = await searchService.searchPage("", 0, 2, undefined, undefined, food());
  const drifted = await searchService.searchPage("", 2, 2, undefined, undefined, food(at("15:30")));
  const stable = await searchService.searchPage(
    "",
    2,
    2,
    undefined,
    undefined,
    food(first.evaluatedAt),
  );
  expect([...first.items, ...stable.items].map(({ id }) => id)).toEqual(full.slice(0, 4));
  expect([...first.items, ...drifted.items].map(({ id }) => id)).not.toEqual(full.slice(0, 4));
});

test("without a time, Food Scope evaluates at the current time and reports it", async () => {
  const before = Date.now();
  const page = await searchService.searchPage("", 0, 50, undefined, undefined, {
    printerOnly: false,
    capabilities: [],
    foodOnly: true,
  });
  expect(page.evaluatedAt).toBeGreaterThanOrEqual(before);
  expect(page.evaluatedAt).toBeLessThanOrEqual(Date.now());
});

test("other scopes do not report an evaluation time", async () => {
  expect(await searchService.searchPage("hunan", 0, 50)).not.toHaveProperty("evaluatedAt");
});
