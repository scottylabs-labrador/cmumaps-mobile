import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { readSnapshotFiles } from "./source.ts";

const geo = { latitude: 40.44, longitude: -79.94 };

const objects: Record<string, unknown> = {
  "floorplans/buildings.json": {
    WEH: {
      name: "Wean",
      osmId: "1",
      floors: ["1"],
      defaultFloor: "1",
      labelPosition: geo,
      shapes: [[geo]],
      hitbox: null,
    },
  },
  "floorplans/placements.json": {
    WEH: { "1": { center: geo, scale: 1, angle: 0, pdfCenter: { x: 1, y: 2 } } },
  },
  "floorplans/floorplans.json": {
    WEH: {
      "1": {
        "100": {
          labelPosition: geo,
          type: "Room",
          coordinates: [[geo]],
        },
      },
    },
  },
  "floorplans/all-graph.json": {
    n1: {
      neighbors: {},
      coordinate: geo,
      floor: { buildingCode: "WEH", level: "1" },
      id: "n1",
      roomName: "100",
    },
  },
};

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function reader(overrides: Record<string, Uint8Array | Error> = {}) {
  return vi.fn(async (key: string) => {
    const override = overrides[key];
    if (override instanceof Error) throw override;
    if (override) return override;
    const value = objects[key];
    if (value === undefined) throw Object.assign(new Error("missing"), { code: "NoSuchKey" });
    return encode(value);
  });
}

test("returns raw bytes for each file and skips a missing printer snapshot", async () => {
  const files = await readSnapshotFiles(reader());
  expect(files.map((file) => file.path)).toEqual([
    "buildings.json",
    "placements.json",
    "floorplans.json",
    "graph.json",
  ]);
  expect(files[0]?.bytes).toEqual(encode(objects["floorplans/buildings.json"]));
});

test("includes a valid printer snapshot", async () => {
  const printers = [
    {
      sourceBuilding: "Wean Hall",
      destination: "Floor 1",
      blackAndWhite: true,
      color: false,
      letter: true,
      tabloid: false,
      duplex: true,
      copyAndScan: false,
      support: [],
      buildingCode: "WEH",
      floorLevel: "1",
      roomName: null,
    },
  ];
  const files = await readSnapshotFiles(reader({ "floorplans/printers.json": encode(printers) }));
  expect(files.at(-1)?.path).toBe("printers.json");
});

test("rejects a file that does not match its schema", async () => {
  await expect(
    readSnapshotFiles(reader({ "floorplans/buildings.json": encode({ WEH: { name: 1 } }) })),
  ).rejects.toThrow("Invalid floorplans/buildings.json");
});

test("rejects graph entries that still use UUID room references", async () => {
  await expect(
    readSnapshotFiles(
      reader({
        "floorplans/all-graph.json": encode({
          n1: {
            neighbors: {},
            coordinate: geo,
            floor: { buildingCode: "WEH", level: "1" },
            id: "n1",
            roomId: "r1",
          },
        }),
      }),
    ),
  ).rejects.toThrow("Invalid floorplans/all-graph.json");
});

test("rejects text that is not JSON", async () => {
  await expect(
    readSnapshotFiles(reader({ "floorplans/placements.json": new TextEncoder().encode("{oops") })),
  ).rejects.toThrow("Invalid floorplans/placements.json");
});

test("fails when a required file is missing", async () => {
  const read = reader({
    "floorplans/all-graph.json": Object.assign(new Error("missing"), { code: "NoSuchKey" }),
  });
  await expect(readSnapshotFiles(read)).rejects.toThrow("missing");
});

test("fails on a printer read error other than a missing object", async () => {
  const read = reader({ "floorplans/printers.json": new Error("access denied") });
  await expect(readSnapshotFiles(read)).rejects.toThrow("access denied");
});
