import { expect, test, vi } from "vite-plus/test";
import { parseQuery } from "../utils/search/parse.ts";
import type { Document, SearchIndex } from "../utils/search/types.ts";

vi.mock("./eateryCache.ts", () => ({
  eateryCache: { get: async () => ({ documents: {}, index: {}, avgDl: 0 }) },
}));
vi.mock("./mapCache.ts", async () => {
  const { parseQuery } = await import("../utils/search/parse.ts");
  const index: SearchIndex = {};
  const documents: Record<string, Document> = {};
  for (const [id, latitude, color, duplex] of [
    ["near", 40.44, false, false],
    ["middle", 40.445, true, false],
    ["far", 40.45, true, true],
  ] as const) {
    const labelPosition = { latitude, longitude: -79.94 };
    const capabilities = {
      blackAndWhite: true,
      color,
      duplex,
      tabloid: false,
      copyAndScan: false,
    };
    const terms = [
      "printer",
      id,
      ...(color ? ["color"] : []),
      ...(duplex ? ["duplex"] : []),
    ].flatMap(parseQuery);
    documents[`printer:${id}`] = {
      id,
      nameWithSpace: id,
      fullNameWithSpace: id,
      alias: "Printer",
      labelPosition,
      type: "printer",
      numTerms: terms.length,
      printer: {
        id,
        buildingCode: "BH",
        floorLevel: "1",
        roomName: id,
        labelPosition,
        displayText: id,
        capabilities,
        support: [],
        waypoint: id,
        waypointLabel: id,
      },
    };
    for (const term of new Set(terms)) {
      (index[term] ??= []).push([`printer:${id}`, terms.filter((value) => value === term).length]);
    }
  }
  const avgDl = Object.values(documents).reduce((sum, doc) => sum + doc.numTerms, 0) / 3;
  return { mapCache: { get: async () => ({ search: { documents, index, avgDl } }) } };
});

import { searchService, type SearchFilters } from "./searchService.ts";

async function allIds(query: string, latitude?: number, filters?: SearchFilters) {
  const ids: string[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page: Awaited<ReturnType<typeof searchService.searchPage>> =
      await searchService.searchPage(query, offset, 1, latitude, -79.94, filters);
    ids.push(...page.items.map(({ id }) => id));
    offset = page.nextOffset;
  }
  return ids;
}

test("Printer Scope filters by capabilities and keeps BM25 order", async () => {
  const color = await allIds("printer", 40.44, { printerOnly: true, capabilities: ["color"] });
  expect(color).toEqual(["middle", "far"]);
  expect(
    await allIds("printer", undefined, { printerOnly: true, capabilities: ["color"] }),
  ).toEqual(color);
  expect(
    await allIds("printer", 40.44, { printerOnly: true, capabilities: ["color", "duplex"] }),
  ).toEqual(["far"]);
  expect(await allIds("printer", 40.44, { printerOnly: true, capabilities: ["tabloid"] })).toEqual(
    [],
  );
  expect(await allIds("printer", 40.44, { printerOnly: true, capabilities: [] })).toEqual(
    await allIds("printer", undefined, { printerOnly: true, capabilities: [] }),
  );
});

test("Printer Scope ranks text matches ahead of nearer non-matches", async () => {
  // Standing on "near" still returns only the BM25 hit for "middle".
  expect(await allIds("middle", 40.44, { printerOnly: true, capabilities: [] })).toEqual([
    "middle",
  ]);
});

test("plain Printer searches use distance and tolerate unavailable coordinates", async () => {
  expect(await allIds("printer", 40.44)).toEqual(["near", "middle", "far"]);
  expect(await allIds("printing", 40.45)).toEqual(["far", "middle", "near"]);
  expect(await allIds("printer", 91)).toEqual(await allIds("printer"));
});

test.each([
  ["color printer", "middle"],
  ["duplex printer", "far"],
])(
  "%s gives capability matches text relevance without proximity reordering",
  async (query, first) => {
    expect(parseQuery(query)).not.toHaveLength(0);
    const expected = await allIds(query);
    expect(expected[0]).toBe(first);
    expect(expected).toContain("near");
    expect(await allIds(query, 40.44)).toEqual(expected);
    expect(await allIds(query, 40.45)).toEqual(expected);
  },
);

test("a standalone capability is searchable without a special query rule", async () => {
  expect(await allIds("duplex")).toEqual(["far"]);
  expect(await allIds("duplex", 40.44)).toEqual(["far"]);
});

test("Printer detail resolves by its canonical map target", async () => {
  expect(await searchService.printer("far")).toMatchObject({
    capabilities: { color: true, duplex: true },
  });
  expect(await searchService.printer("missing")).toBeUndefined();
});
