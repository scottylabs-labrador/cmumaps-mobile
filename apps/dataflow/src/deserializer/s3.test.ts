import { mkdtemp, rm, writeFile } from "node:fs/promises";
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

async function writeRequired(dir: string) {
  await writeFile(join(dir, "buildings.json"), JSON.stringify(buildings));
  await writeFile(join(dir, "placements.json"), JSON.stringify(placements));
  await writeFile(join(dir, "rooms.json"), JSON.stringify(rooms));
  await writeFile(join(dir, "outlines.json"), JSON.stringify(outlines));
  await writeFile(join(dir, "graph.json"), JSON.stringify(graph));
}

test("loadFloorplansFromDir reads required files and treats printers as optional", async () => {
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
    expect(files.printers).toBeNull();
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
