import type { EateryAvailability } from "@cmumaps/common";
import { expect, test } from "vite-plus/test";
import {
  compareEateryAvailability,
  type EateryRow,
  eateryAvailability,
  eateryToDocument,
} from "./eateries.ts";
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
  latitude: null,
  longitude: null,
  room: { floorLevel: "A", labelLatitude: 40.443, labelLongitude: -79.945 },
};

const outside: EateryRow = {
  ...base,
  conceptId: 201,
  name: "Taco Truck",
  location: "Schenley Drive",
  description: null,
  buildingCode: null,
  roomName: null,
  latitude: 40.441,
  longitude: -79.943,
  room: null,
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
      hours: base.hours,
      publishedScheduleDates: base.publishedScheduleDates,
    },
  });
});

test("an outside Eatery is a document at its stored coordinates", () => {
  const result = eateryToDocument(outside);
  expect(result?.doc.labelPosition).toEqual({ latitude: 40.441, longitude: -79.943 });
  expect(result?.doc.floor).toBeUndefined();
  expect(result?.doc.eatery).toMatchObject({
    buildingCode: null,
    floorLevel: null,
    roomName: null,
    labelPosition: { latitude: 40.441, longitude: -79.943 },
  });
  expect(result?.doc.eatery).not.toHaveProperty("nodeId");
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

test("an Eatery without a complete location is skipped", () => {
  expect(eateryToDocument({ ...atRoom, room: null })).toBeNull();
  expect(eateryToDocument({ ...outside, latitude: null })).toBeNull();
});

const ny = (iso: string, offset = "-05:00") => Date.parse(`${iso}${offset}`);
const day = { start: ny("2026-12-16T09:00"), end: ny("2026-12-16T17:00") };

test("inside an interval an Eatery is open until it ends, and the end is exclusive", () => {
  const eatery = { hours: [day], publishedScheduleDates: ["2026-12-16"] };
  expect(eateryAvailability(eatery, day.start)).toEqual({
    category: "open",
    opensAt: null,
    closesAt: day.end,
  });
  expect(eateryAvailability(eatery, day.end - 1).category).toBe("open");
  expect(eateryAvailability(eatery, day.end).category).toBe("closed");
  expect(eateryAvailability(eatery, day.start - 1).category).toBe("opensLater");
});

test("before opening, the first opening later the same Pittsburgh day is reported", () => {
  const eatery = {
    hours: [
      { start: ny("2026-12-17T08:00"), end: ny("2026-12-17T12:00") },
      { start: ny("2026-12-16T18:00"), end: ny("2026-12-16T20:00") },
      day,
    ],
    publishedScheduleDates: ["2026-12-16", "2026-12-17"],
  };
  expect(eateryAvailability(eatery, ny("2026-12-16T07:00"))).toEqual({
    category: "opensLater",
    opensAt: day.start,
    closesAt: null,
  });
  // Tomorrow's opening does not make an Eatery that is done for today "opens later".
  expect(eateryAvailability(eatery, ny("2026-12-16T21:00")).category).toBe("closed");
});

test("split shifts and overnight hours", () => {
  const eatery = {
    hours: [
      { start: ny("2026-12-16T08:00"), end: ny("2026-12-16T14:00") },
      { start: ny("2026-12-16T17:00"), end: ny("2026-12-17T02:00") },
    ],
    publishedScheduleDates: ["2026-12-16", "2026-12-17"],
  };
  expect(eateryAvailability(eatery, ny("2026-12-16T15:00"))).toMatchObject({
    category: "opensLater",
    opensAt: ny("2026-12-16T17:00"),
  });
  expect(eateryAvailability(eatery, ny("2026-12-17T01:00"))).toMatchObject({
    category: "open",
    closesAt: ny("2026-12-17T02:00"),
  });
  expect(eateryAvailability(eatery, ny("2026-12-17T03:00")).category).toBe("closed");
});

test("a published closed day is Closed for today, and a missing day is Hours unavailable", () => {
  const closedToday = { hours: [], publishedScheduleDates: ["2026-12-16"] };
  expect(eateryAvailability(closedToday, ny("2026-12-16T12:00")).category).toBe("closed");
  expect(eateryAvailability(closedToday, ny("2026-12-17T12:00")).category).toBe("unavailable");
  // Rows from before published dates were stored cannot prove a closure.
  expect(
    eateryAvailability({ hours: [], publishedScheduleDates: [] }, ny("2026-12-16T12:00")).category,
  ).toBe("unavailable");
  // They can still prove an Eatery is open now or opens later today.
  expect(
    eateryAvailability({ hours: [day], publishedScheduleDates: [] }, ny("2026-12-16T12:00"))
      .category,
  ).toBe("open");
});

test("today is the Pittsburgh day, not the UTC day", () => {
  // 9 p.m. in Pittsburgh is already December 17 in UTC.
  const eatery = {
    hours: [{ start: ny("2026-12-16T23:45"), end: ny("2026-12-17T01:00") }],
    publishedScheduleDates: ["2026-12-16"],
  };
  expect(eateryAvailability(eatery, ny("2026-12-16T21:00")).category).toBe("opensLater");
  expect(
    eateryAvailability(
      {
        hours: [{ start: ny("2026-12-17T00:30"), end: ny("2026-12-17T08:00") }],
        publishedScheduleDates: [],
      },
      ny("2026-12-16T23:30"),
    ).category,
  ).toBe("unavailable");
});

test("the spring clock change does not move today's opening", () => {
  const eatery = {
    hours: [{ start: ny("2026-03-08T09:00", "-04:00"), end: ny("2026-03-08T17:00", "-04:00") }],
    publishedScheduleDates: ["2026-03-08"],
  };
  expect(eateryAvailability(eatery, ny("2026-03-08T06:00", "-04:00"))).toMatchObject({
    category: "opensLater",
    opensAt: ny("2026-03-08T09:00", "-04:00"),
  });
  expect(eateryAvailability(eatery, ny("2026-03-08T17:00", "-04:00")).category).toBe("closed");
});

test("availability orders open by soonest closing, then opening by soonest opening", () => {
  const available = (category: EateryAvailability["category"], time: number | null = null) =>
    ({
      category,
      opensAt: category === "opensLater" ? time : null,
      closesAt: category === "open" ? time : null,
    }) satisfies EateryAvailability;
  const list = [
    available("unavailable"),
    available("closed"),
    available("opensLater", 30),
    available("open", 90),
    available("opensLater", 10),
    available("open", 50),
  ];
  expect(list.toSorted(compareEateryAvailability)).toEqual([
    available("open", 50),
    available("open", 90),
    available("opensLater", 10),
    available("opensLater", 30),
    available("closed"),
    available("unavailable"),
  ]);
  expect(compareEateryAvailability(available("open", 5), available("open", 5))).toBe(0);
});
