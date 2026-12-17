import type { GeoNodes } from "@cmumaps/common";
import { expect, test } from "vite-plus/test";
import { getPreciseRoute, parseWaypoint, waypointToNodes } from "./pathfinder.ts";

test("parses all explicit waypoint types and keeps legacy inputs working", () => {
  const coordinate = { type: "Coordinate", coordinate: { latitude: 40, longitude: -79 } };
  const building = { type: "Building", buildingCode: "BH" };
  const roomId = "03b1ddb1-28cb-590d-9a9f-850200737bef";
  expect(parseWaypoint("coordinate:40,-79")).toEqual(coordinate);
  expect(parseWaypoint("40,-79")).toEqual(coordinate);
  expect(parseWaypoint("building:BH")).toEqual(building);
  expect(parseWaypoint("BH")).toEqual(building);
  expect(parseWaypoint("floor:BH-A")).toEqual({ type: "Floor", floorCode: "BH-A" });
  expect(parseWaypoint(`room:${roomId}`)).toEqual({ type: "Room", roomId });
  expect(parseWaypoint(roomId)).toEqual({ type: "Room", roomId });
  expect(parseWaypoint("room:DH-1")).toEqual({ type: "Room", roomId: "DH-1" });
  expect(parseWaypoint("DH-1")).toEqual({ type: "Room", roomId: "DH-1" });
  expect(parseWaypoint("room:MI-450??")).toEqual({ type: "Room", roomId: "MI-450??" });
  expect(() => parseWaypoint("coordinate:40,")).toThrow("Invalid coordinate waypoint");
});

test("building fallback and route serialization leave the shared graph unchanged", () => {
  const node = {
    id: "outside-node",
    pos: { latitude: 40, longitude: -79 },
    neighbors: {},
    roomId: null,
  };
  const cached: GeoNodes = { [node.id]: node };
  const building = {
    buildingCode: "BH",
    name: "Baker Hall",
    labelLatitude: 40.001,
    labelLongitude: -79,
    osmId: null,
    shape: [],
    hitbox: null,
    defaultOrdinal: null,
  };
  const requestGraph = { ...cached };
  expect(
    waypointToNodes({ type: "Building", buildingCode: "BH" }, requestGraph, [building]),
  ).toEqual(["BH"]);
  expect(requestGraph[node.id]?.neighbors).toEqual({ BH: {} });
  expect(cached).toEqual({ [node.id]: { ...node, neighbors: {} } });

  const destination = requestGraph["BH"];
  if (!destination) throw new Error("Missing fallback node");
  const result = getPreciseRoute({ path: [node, destination], distance: 100 });
  expect(result.path.path[0]?.neighbors["BH"]?.dist).toBeGreaterThan(0);
  expect(node.neighbors).toEqual({});
});
