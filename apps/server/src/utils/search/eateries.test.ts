import { expect, test } from "vite-plus/test";
import { type EateryRow, eateryToDocument } from "./eateries.ts";
import { parseQuery } from "./parse.ts";

const base = {
  conceptId: 110,
  name: "Hunan Express",
  location: "Newell-Simon Atrium",
  description: "Authentic Chinese cuisine.",
  imageUrl: null,
  menuUrl: null,
  hours: [{ start: 1_000, end: 2_000 }],
  publishedScheduleDates: ["2026-12-16"],
  scrapedAt: new Date(0),
};

const atRoom: EateryRow = {
  ...base,
  buildingCode: "NSH",
  roomName: "A1",
  nodeId: null,
  room: { floorLevel: "A", labelLatitude: 40.443, labelLongitude: -79.945 },
  node: null,
};

const outside: EateryRow = {
  ...base,
  conceptId: 201,
  name: "Taco Truck",
  location: "Schenley Drive",
  description: null,
  buildingCode: null,
  roomName: null,
  nodeId: "outside-1",
  room: null,
  node: { latitude: 40.441, longitude: -79.943 },
};

test("a Room Eatery is a document at its Room with its Floor", () => {
  const result = eateryToDocument(atRoom);
  expect(result?.doc).toMatchObject({
    id: "110",
    type: "eatery",
    nameWithSpace: "Hunan Express",
    fullNameWithSpace: "Hunan Express, Newell-Simon Atrium",
    labelPosition: { latitude: 40.443, longitude: -79.945 },
    floor: { buildingCode: "NSH", level: "A" },
    eatery: {
      id: "110",
      buildingCode: "NSH",
      floorLevel: "A",
      roomName: "A1",
      nodeId: null,
      hours: base.hours,
      publishedScheduleDates: base.publishedScheduleDates,
    },
  });
});

test("an outside Eatery is a document at its outside node", () => {
  const result = eateryToDocument(outside);
  expect(result?.doc.labelPosition).toEqual({ latitude: 40.441, longitude: -79.943 });
  expect(result?.doc.floor).toBeUndefined();
  expect(result?.doc.eatery).toMatchObject({
    buildingCode: null,
    floorLevel: null,
    roomName: null,
    nodeId: "outside-1",
  });
});

test("name, location, and description are indexed, and the term count matches", () => {
  const result = eateryToDocument(atRoom);
  const terms = ["Hunan Express", "Newell-Simon Atrium", "Authentic Chinese cuisine."].flatMap(
    parseQuery,
  );
  expect(result?.terms).toEqual(terms);
  expect(result?.doc.numTerms).toBe(terms.length);
  expect(eateryToDocument(outside)?.terms).toEqual(
    ["Taco Truck", "Schenley Drive"].flatMap(parseQuery),
  );
});

test("Eateries sharing a Room stay distinct documents", () => {
  const first = eateryToDocument(atRoom);
  const second = eateryToDocument({ ...atRoom, conceptId: 111, name: "Boba Bar" });
  expect(first?.doc.id).toBe("110");
  expect(second?.doc.id).toBe("111");
  expect(second?.doc.labelPosition).toEqual(first?.doc.labelPosition);
});

test("an Eatery whose target row is missing is skipped", () => {
  expect(eateryToDocument({ ...atRoom, room: null })).toBeNull();
  expect(eateryToDocument({ ...outside, node: null })).toBeNull();
});
