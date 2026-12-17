import { expect, test, vi } from "vite-plus/test";
import type { EateryRow } from "./eateries.ts";
import { parseQuery } from "./parse.ts";

// The index builder imports the database client, which needs a connection string.
vi.mock("@cmumaps/db/client", () => ({ db: {} }));
const { buildEaterySearchContext } = await import("./build.ts");

const row = (conceptId: number, name: string): EateryRow => ({
  conceptId,
  name,
  location: "Campus",
  description: null,
  imageUrl: null,
  menuUrl: null,
  buildingCode: null,
  roomName: null,
  nodeId: `outside-${conceptId}`,
  hours: [],
  publishedScheduleDates: [],
  scrapedAt: new Date(0),
  room: null,
  node: { latitude: 40.44, longitude: -79.94 },
});

test("the Eatery index holds only Eateries, keyed by concept ID", () => {
  const { index, documents } = buildEaterySearchContext([row(1, "Hunan Express"), row(2, "Cafe")]);
  expect(Object.keys(documents).toSorted()).toEqual(["eatery:1", "eatery:2"]);
  for (const trigram of parseQuery("hunan express")) {
    expect(index[trigram]).toEqual([["eatery:1", 1]]);
  }
});

test("BM25 statistics come from the Eatery documents alone", () => {
  const { documents, avgDl } = buildEaterySearchContext([row(1, "Hunan Express"), row(2, "Cafe")]);
  const lengths = Object.values(documents).map((doc) => doc.numTerms);
  expect(avgDl).toBe((lengths[0]! + lengths[1]!) / 2);
  expect(buildEaterySearchContext([]).avgDl).toBe(0);
});

test("an Eatery without a map target is left out of the index", () => {
  const { documents } = buildEaterySearchContext([
    row(1, "Hunan Express"),
    { ...row(2, "Lost"), node: null },
  ]);
  expect(Object.keys(documents)).toEqual(["eatery:1"]);
});
