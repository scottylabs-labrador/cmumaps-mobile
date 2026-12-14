import type { GeoNodes } from "@cmumaps/common";
import { expect, test } from "vite-plus/test";
import { getPreciseRoute, waypointToNodes } from "./pathfinder.ts";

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
