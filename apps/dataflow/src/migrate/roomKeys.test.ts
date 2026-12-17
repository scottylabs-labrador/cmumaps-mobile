import { expect, test } from "vite-plus/test";
import { migrateRoomKeys } from "./roomKeys.ts";

const coordinate = { latitude: 40, longitude: -79 };
const floor = { buildingCode: "GQ3", level: "3" };

function room(id: string, name: string, level = "3", type = "Office", latitude = 40) {
  const labelPosition = { ...coordinate, latitude };
  return {
    id,
    name,
    floor: { ...floor, level },
    type,
    labelPosition,
    coordinates: [[labelPosition]],
    aliases: [`alias-${id}`],
  };
}

function node(id: string, roomId: string | null, neighbors: string[] = [], level = "3") {
  return {
    id,
    roomId,
    coordinate,
    floor: { ...floor, level },
    neighbors: Object.fromEntries(neighbors.map((to) => [to, { dist: 1, toFloorInfo: null }])),
  };
}

function convert(floorplans: unknown, graph: unknown) {
  const encoder = new TextEncoder();
  return migrateRoomKeys(
    encoder.encode(JSON.stringify(floorplans)),
    encoder.encode(JSON.stringify(graph)),
  );
}

test("merges same-floor duplicates with the metadata from the more connected room", () => {
  const less = room("a", "302 ?", "3", "Office", 40);
  const more = room("z", "302 ?", "3", "Corridor", 41);
  const { floorplans, graph, report } = convert(
    { GQ3: { "3": { a: less, z: more } } },
    { first: node("first", "a"), second: node("second", "z"), third: node("third", "z") },
  );
  expect(floorplans).toEqual({
    GQ3: {
      "3": {
        "302 ?": {
          aliases: more.aliases,
          coordinates: [...more.coordinates, ...less.coordinates],
          labelPosition: more.labelPosition,
          type: more.type,
        },
      },
    },
  });
  for (const entry of Object.values(graph)) {
    expect(entry.roomName).toBe("302 ?");
    expect(entry).not.toHaveProperty("roomId");
  }
  expect(report.duplicateGroupsMerged).toBe(1);
  expect(report.duplicateRoomsMerged).toBe(1);
  expect(report.typeConflicts).toEqual([
    {
      buildingCode: "GQ3",
      level: "3",
      roomName: "302 ?",
      kept: { id: "z", type: "Corridor", nodes: 2 },
      merged: [{ id: "a", type: "Office", nodes: 1 }],
    },
  ]);
});

test("breaks node-count ties by legacy ID regardless of input order", () => {
  const a = room("a", "302", "3", "Office");
  const z = room("z", "302", "3", "Corridor");
  const forward = convert({ GQ3: { "3": { a, z } } }, {});
  const reverse = convert({ GQ3: { "3": { z, a } } }, {});
  expect(forward).toEqual(reverse);
  expect(reverse.floorplans["GQ3"]?.["3"]?.["302"]?.type).toBe("Office");
});

test("prunes unnamed leaf chains and isolated nodes but keeps directed bridges", () => {
  const { floorplans, graph, report } = convert(
    { GQ3: { "3": { a: room("a", "301"), b: room("b", "302"), u: room("u", "") } } },
    {
      start: node("start", "a", ["bridge", "leaf1"]),
      bridge: node("bridge", "u", ["end"]),
      end: node("end", "b"),
      leaf1: node("leaf1", "u", ["leaf2"]),
      leaf2: node("leaf2", "u", ["leaf1"]),
      isolated: node("isolated", "u", ["isolated"]),
      other: node("other", null),
    },
  );
  expect(Object.keys(floorplans["GQ3"]?.["3"] ?? {})).toEqual(["301", "302"]);
  expect(Object.keys(graph)).toEqual(["start", "bridge", "end", "other"]);
  expect(graph["bridge"]?.roomName).toBeNull();
  expect(graph["other"]?.roomName).toBeNull();
  expect(Object.keys(graph["start"]?.neighbors ?? {})).toEqual(["bridge"]);
  expect(Object.keys(graph["bridge"]?.neighbors ?? {})).toEqual(["end"]);
  expect(report).toMatchObject({
    unnamedRoomsDropped: 1,
    nodesDeleted: 3,
    roomReferencesCleared: 1,
    edgesDeleted: 4,
  });
});

test("renames both GQ3 CK01 rooms and uses the new names in graph references", () => {
  const { floorplans, graph, report } = convert(
    { GQ3: { "3": { a: room("a", "CK01") }, A: { b: room("b", "CK01", "A") } } },
    { first: node("first", "a"), second: node("second", "b", [], "A") },
  );
  expect(Object.keys(floorplans["GQ3"]?.["3"] ?? {})).toEqual(["3CK01"]);
  expect(Object.keys(floorplans["GQ3"]?.["A"] ?? {})).toEqual(["ACK01"]);
  expect(graph["first"]?.roomName).toBe("3CK01");
  expect(graph["second"]?.roomName).toBe("ACK01");
  expect(report.renames).toEqual([
    { buildingCode: "GQ3", level: "3", from: "CK01", to: "3CK01" },
    { buildingCode: "GQ3", level: "A", from: "CK01", to: "ACK01" },
  ]);
});

test("rejects unresolved cross-floor names and collisions with the planned renames", () => {
  expect(() =>
    convert({ GQ3: { "3": { a: room("a", "302") }, A: { b: room("b", "302", "A") } } }, {}),
  ).toThrow("appears on levels");
  expect(() =>
    convert({ GQ3: { "3": { a: room("a", "CK01"), b: room("b", "3CK01") } } }, {}),
  ).toThrow("Rename collides");
});

test("rejects dangling references and mismatched node floors before converting", () => {
  const floorplans = { GQ3: { "3": { a: room("a", "302") } } };
  expect(() => convert(floorplans, { first: node("first", "missing") })).toThrow(
    "references missing room ID",
  );
  expect(() => convert(floorplans, { first: node("first", "a", [], "A") })).toThrow(
    "are on different floors",
  );
  expect(() => convert(floorplans, { first: node("first", "a", ["missing"]) })).toThrow(
    "references missing node",
  );
});
