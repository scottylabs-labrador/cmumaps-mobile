import type { Buildings } from "@cmumaps/common";
import { expect, test } from "vite-plus/test";
import { parseWaypoint } from "../path/pathfinder.ts";
import { printerToDocument } from "./printers.ts";
import type { FloorPlans } from "./types.ts";

const buildings: Buildings = {
  HALL: {
    name: "Example Hall",
    code: "HALL",
    defaultOrdinal: null,
    defaultFloor: "1",
    labelLatitude: 40.43,
    labelLongitude: -79.95,
    shape: [],
    hitbox: [],
    floors: ["1"],
    isMapped: true,
  },
};
const floor = { buildingCode: "HALL", level: "1" };
const roomPosition = { latitude: 40.44, longitude: -79.94 };
const floors = new Map([["HALL-1", { centerLatitude: 40.45, centerLongitude: -79.94 }]]);
const floorplans: FloorPlans = {
  HALL: {
    "1": {
      "HALL-101": {
        name: "101",
        id: "HALL-101",
        floor,
        labelPosition: roomPosition,
        type: "Classroom",
        alias: [],
      },
    },
  },
};
const listing = {
  buildingCode: "HALL",
  floorLevel: "1",
  roomName: "101",
  displayText: "Example Hall, Room 101",
  support: [],
  blackAndWhite: true,
  color: false,
  letter: true,
  tabloid: false,
  duplex: true,
  copyAndScan: false,
};

test("Printer documents index supported capabilities and use their mapped position", () => {
  const result = printerToDocument(
    listing,
    buildings,
    floorplans,
    floors,
    new Set(["HALL-101"]),
    new Set(),
  );
  expect(result?.doc.printer).toMatchObject({
    id: "HALL-101",
    waypoint: "room:HALL-101",
    labelPosition: roomPosition,
  });
  expect(result?.terms).toContain("upl");
  expect(result?.terms).not.toContain("olo");
});

test("Printer Directions fall back to the floor, then the building, when graph nodes are absent", () => {
  const floorFallback = printerToDocument(
    listing,
    buildings,
    floorplans,
    floors,
    new Set(),
    new Set(["HALL-1"]),
  );
  expect(floorFallback?.doc.printer).toMatchObject({
    waypoint: "floor:HALL-1",
    waypointLabel: expect.stringContaining("route to Example Hall Floor 1"),
  });
  const buildingFallback = printerToDocument(
    listing,
    buildings,
    floorplans,
    floors,
    new Set(),
    new Set(),
  );
  const waypoint = buildingFallback?.doc.printer?.waypoint ?? "";
  expect(parseWaypoint(waypoint)).toEqual({ type: "Building", buildingCode: "HALL" });
  expect(buildingFallback?.doc.printer?.waypointLabel).toContain("route to Example Hall");
});

test("floor Printers use the floor center rather than the building marker", () => {
  const result = printerToDocument(
    { ...listing, roomName: null },
    buildings,
    floorplans,
    floors,
    new Set(),
    new Set(["HALL-1"]),
  );
  expect(result?.doc.printer).toMatchObject({
    id: "HALL-1",
    roomName: null,
    labelPosition: { latitude: 40.45, longitude: -79.94 },
  });
});
