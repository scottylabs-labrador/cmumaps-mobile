import { expect, test, vi } from "vite-plus/test";
import type { Document, SearchIndex } from "../utils/search/types.ts";

vi.mock("./mapCache.ts", async () => {
  const { eateryToDocument } = await import("../utils/search/eateries.ts");
  const { parseQuery } = await import("../utils/search/parse.ts");
  const index: SearchIndex = {};
  const documents: Record<string, Document> = {};
  const add = (key: string, doc: Document, terms: string[]) => {
    documents[key] = doc;
    for (const term of new Set(terms)) {
      (index[term] ??= []).push([key, terms.filter((value) => value === term).length]);
    }
  };

  const base = {
    imageUrl: null,
    menuUrl: null,
    description: null,
    hours: [],
    publishedScheduleDates: [],
    scrapedAt: new Date(0),
    buildingCode: null,
    roomName: null,
    room: null,
    node: { latitude: 40.44, longitude: -79.94 },
  };
  for (const [conceptId, name] of [
    [1, "Hunan Express"],
    [2, "Hunan Garden"],
    [3, "Tartan Cafe"],
  ] as const) {
    const result = eateryToDocument({
      ...base,
      conceptId,
      name,
      location: "Campus",
      nodeId: `outside-${conceptId}`,
    });
    if (!result) throw new Error("fixture failed");
    add(`eatery:${conceptId}`, result.doc, result.terms);
  }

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
  const avgDl = Object.values(documents).reduce((sum, doc) => sum + doc.numTerms, 0) / 6;
  return { mapCache: { get: async () => ({ search: { documents, index, avgDl } }) } };
});

import { searchService } from "./searchService.ts";

async function ids(query: string, filters?: Parameters<typeof searchService.searchPage>[5]) {
  const page = await searchService.searchPage(query, 0, 50, undefined, undefined, filters);
  return page.items.map(({ id, type }) => `${type}:${id}`);
}

test("regular search leaves Eateries out, since Rooms already carry their names", async () => {
  expect((await ids("hunan")).toSorted()).toEqual(["printer:HH-1", "room:HH-100"]);
  expect(await ids("tartan")).toEqual([]);
  expect(await ids("printer")).toEqual(["printer:HH-1"]);
});

test("Printer Scope never returns Eateries", async () => {
  expect(await ids("hunan", { printerOnly: true, capabilities: [] })).toEqual(["printer:HH-1"]);
});

test("Food Scope eligibility is Eateries only, scored by the shared BM25 corpus", async () => {
  const filters = { printerOnly: false, capabilities: [], foodOnly: true };
  const found = await ids("hunan", filters);
  expect(found.toSorted()).toEqual(["eatery:1", "eatery:2"]);
  expect(await ids("tartan", filters)).toEqual(["eatery:3"]);
  expect(await ids("printer", filters)).toEqual([]);
});
