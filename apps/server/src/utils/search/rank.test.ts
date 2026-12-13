import { LATITUDE_RATIO } from "@cmumaps/common";
import { expect, test } from "vite-plus/test";
import { isValidSearchPosition, rankNearbyRooms } from "./rank.ts";
import type { Document } from "./types.ts";

const origin = { latitude: 0, longitude: -79.94 };

test("accepts finite bounds and rejects invalid search coordinates", () => {
  expect(isValidSearchPosition(origin)).toBe(true);
  expect(isValidSearchPosition({ latitude: -90, longitude: 180 })).toBe(true);
  expect(isValidSearchPosition({ latitude: 90.1, longitude: 0 })).toBe(false);
  expect(isValidSearchPosition({ latitude: 0, longitude: -180.1 })).toBe(false);
  expect(isValidSearchPosition({ latitude: Number.NaN, longitude: 0 })).toBe(false);
  expect(isValidSearchPosition({ latitude: 0, longitude: Number.POSITIVE_INFINITY })).toBe(false);
});

const room = (id: string, meters: number, buildingCode = "CUC", level = "1"): Document => ({
  id,
  type: "room",
  nameWithSpace: `${buildingCode} ${id}`,
  fullNameWithSpace: `${buildingCode} ${id}`,
  labelPosition: { latitude: meters / LATITUDE_RATIO, longitude: origin.longitude },
  floor: { buildingCode, level },
  alias: "",
  numTerms: 0,
});

test("ranks up to five rooms across buildings and floors by distance with stable ties", () => {
  const documents = {
    far: room("far", 60),
    fifth: room("fifth", 50),
    fourth: room("fourth", 40, "GHC", "9"),
    tieB: room("tieB", 20, "GHC", "2"),
    tieA: room("tieA", 20, "CUC", "3"),
    closest: room("closest", 1),
    building: { ...room("building", 0), type: "building" as const },
    floor: { ...room("floor", 0), type: "floor" as const },
  };
  expect(rankNearbyRooms(documents, origin).map(({ id }) => id)).toEqual([
    "closest",
    "tieA",
    "tieB",
    "fourth",
    "fifth",
  ]);
});

test("includes the 100-meter boundary and omits rooms outside it or without coordinates", () => {
  const edge = room("edge", 100);
  expect(
    rankNearbyRooms(
      {
        edge,
        outside: room("outside", 100.01),
        missing: { ...room("missing", 0), labelPosition: null },
      },
      origin,
    ),
  ).toEqual([edge]);
  expect(rankNearbyRooms({ outside: room("outside", 101) }, origin)).toEqual([]);
});
