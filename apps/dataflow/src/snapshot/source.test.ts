import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { readSnapshotFiles } from "./source.ts";

const geo = { latitude: 40.44, longitude: -79.94 };

const objects: Record<string, unknown> = {
  "buildings.json": {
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
  "placements.json": {
    WEH: { "1": { center: geo, scale: 1, angle: 0, pdfCenter: { x: 1, y: 2 } } },
  },
  "rooms.json": {
    WEH: {
      "1": {
        "100": {
          labelPosition: geo,
          type: "Room",
        },
      },
    },
  },
  "outlines.json": { WEH: { "1": { "100": { coordinates: [[geo]] } } } },
  "graph.json": {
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

test("formats required snapshots and allows a missing printer snapshot", async () => {
  const files = await readSnapshotFiles(reader());
  expect(files.map((file) => file.path)).toEqual([
    "rooms.json",
    "outlines.json",
    "buildings.json",
    "placements.json",
    "graph.json",
  ]);
  for (const { path, bytes } of files) {
    expect(new TextDecoder().decode(bytes)).toBe(`${JSON.stringify(objects[path], null, 2)}\n`);
  }
});

test("produces identical GitHub files for compact and formatted bucket JSON", async () => {
  const formatted = new TextEncoder().encode(
    `  ${JSON.stringify(objects["graph.json"], null, 4)}\n`,
  );
  const expected = await readSnapshotFiles(reader());
  await expect(readSnapshotFiles(reader({ "graph.json": formatted }))).resolves.toEqual(expected);
});

test.each(["rooms.json", "outlines.json"])("requires %s", async (path) => {
  const missing = Object.assign(new Error(`missing ${path}`), { code: "NoSuchKey" });
  await expect(readSnapshotFiles(reader({ [path]: missing }))).rejects.toThrow(missing.message);
});

test("rejects room files with unmatched outlines", async () => {
  await expect(readSnapshotFiles(reader({ "outlines.json": encode({}) }))).rejects.toThrow(
    "Missing floorplan outline: WEH/1/100",
  );
});

test("formats a valid printer snapshot", async () => {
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
  const files = await readSnapshotFiles(reader({ "printers.json": encode(printers) }));
  expect(files.at(-1)).toEqual({
    path: "printers.json",
    bytes: new TextEncoder().encode(`${JSON.stringify(printers, null, 2)}\n`),
  });
});

test("rejects a file that does not match its schema", async () => {
  await expect(
    readSnapshotFiles(reader({ "buildings.json": encode({ WEH: { name: 1 } }) })),
  ).rejects.toThrow("Invalid buildings.json");
});

test("rejects graph entries that still use UUID room references", async () => {
  await expect(
    readSnapshotFiles(
      reader({
        "graph.json": encode({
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
  ).rejects.toThrow("Invalid graph.json");
});

test("rejects text that is not JSON", async () => {
  await expect(
    readSnapshotFiles(reader({ "placements.json": new TextEncoder().encode("{oops") })),
  ).rejects.toThrow("Invalid placements.json");
});

test("fails when a required file is missing", async () => {
  const read = reader({
    "graph.json": Object.assign(new Error("missing"), { code: "NoSuchKey" }),
  });
  await expect(readSnapshotFiles(read)).rejects.toThrow("missing");
});

test("fails on a printer read error other than a missing object", async () => {
  const read = reader({ "printers.json": new Error("access denied") });
  await expect(readSnapshotFiles(read)).rejects.toThrow("access denied");
});
