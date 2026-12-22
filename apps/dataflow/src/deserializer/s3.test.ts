import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { loadFloorplansFromDir } from "./s3.ts";

const geo = { latitude: 40.44, longitude: -79.94 };
const local = { x: 1, y: 2 };

const buildings = {
  WEH: {
    name: "Wean",
    osmId: "1",
    floors: ["1"],
    defaultFloor: "1",
    labelPosition: geo,
    shapes: [[geo]],
    hitbox: null,
  },
};

const placements = {
  WEH: {
    "1": { geoCenter: geo, scale: 1, angle: 0, localCenter: local },
  },
};

const rooms = {
  WEH: {
    "1": {
      "100 ?": {
        labelPosition: geo,
        type: "Room",
        aliases: ["First alias", "Map label"],
        displayAlias: "Map label",
      },
    },
  },
};

const outlines = { WEH: { "1": { "100 ?": { coordinates: [[geo]] } } } };

const graph = {
  n1: {
    neighbors: {},
    coordinate: geo,
    floor: { buildingCode: "WEH", level: "1" },
    id: "n1",
    roomName: "100 ?",
  },
};

const printers = [
  {
    sourceBuilding: "Wean Hall",
    destination: "Room 100",
    buildingCode: "WEH",
    floorLevel: "1",
    roomName: "100 ?",
    blackAndWhite: true,
    color: false,
    letter: true,
    tabloid: false,
    duplex: true,
    copyAndScan: false,
    support: [],
  },
];

async function writeRequired(dir: string) {
  await writeFile(join(dir, "buildings.json"), JSON.stringify(buildings));
  await writeFile(join(dir, "placements.json"), JSON.stringify(placements));
  await writeFile(join(dir, "rooms.json"), JSON.stringify(rooms));
  await writeFile(join(dir, "outlines.json"), JSON.stringify(outlines));
  await writeFile(join(dir, "graph.json"), JSON.stringify(graph));
  await writeFile(join(dir, "printers.json"), JSON.stringify(printers));
}

test("loadFloorplansFromDir reads required files including printers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir);
    const files = await loadFloorplansFromDir(dir);
    expect(Object.keys(files.buildings)).toEqual(["WEH"]);
    expect(files.graph["n1"]?.roomName).toBe("100 ?");
    expect(files.floorplans["WEH"]?.["1"]?.["100 ?"]).toMatchObject({
      type: "Room",
      aliases: ["First alias", "Map label"],
      displayAlias: "Map label",
    });
    expect(files.printers).toEqual(printers);
    expect(files.eateries).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("local import validates and reads the dining snapshot and its targets together", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir);
    const path = join(dir, "eateries.json");
    const snapshot = {
      scrapedAt: "2026-12-20T05:00:00Z",
      listings: [
        {
          conceptId: 94,
          name: "La Prima",
          location: "Wean",
          description: null,
          imageUrl: null,
          menuUrl: null,
          schedule: { "2026-12-20": [] },
        },
      ],
    };
    await writeFile(path, JSON.stringify(snapshot));
    const targetsPath = join(dir, "eatery-targets.json");
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow("eatery-targets.json");
    await writeFile(targetsPath, "{}");
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow("eatery-targets.json");
    const target = { buildingCode: "WEH", floorLevel: "1", room: "100 ?" };
    await writeFile(targetsPath, JSON.stringify({ "94": target }));
    const files = await loadFloorplansFromDir(dir);
    expect(files.eateries).toEqual(snapshot);
    expect(files.eateryTargets).toEqual(new Map([[94, target]]));
    await writeFile(path, JSON.stringify({ ...snapshot, listings: [] }));
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("requires a valid, nonempty printers.json", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir);
    const path = join(dir, "printers.json");
    await rm(path);
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow(
      `Missing local floorplan file: ${path}`,
    );
    await mkdir(path);
    await expect(loadFloorplansFromDir(dir)).rejects.toMatchObject({ code: "EISDIR" });
    await rm(path, { recursive: true });
    await writeFile(path, "{");
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow(SyntaxError);
    await writeFile(path, "[]");
    await expect(loadFloorplansFromDir(dir)).rejects.toMatchObject({
      issues: [expect.objectContaining({ code: "too_small", minimum: 1 })],
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("requires a valid graph.json", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir);
    await rm(join(dir, "graph.json"));
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow(
      /Missing local floorplan file: .*graph\.json/,
    );
    await writeFile(join(dir, "graph.json"), "{");
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("loadFloorplansFromDir throws when a required file is missing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeFile(join(dir, "buildings.json"), JSON.stringify(buildings));
    await expect(loadFloorplansFromDir(dir)).rejects.toThrow(/Missing local floorplan file/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
