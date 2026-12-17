import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { loadFloorplansFromDir } from "./s3.ts";

const geo = { latitude: 40.44, longitude: -79.94 };
const pdf = { x: 1, y: 2 };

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
    "1": { center: geo, scale: 1, angle: 0, pdfCenter: pdf },
  },
};

const floorplans = {
  WEH: {
    "1": {
      "100 ?": {
        labelPosition: geo,
        type: "Room",
        coordinates: [[geo]],
      },
    },
  },
};

const graph = {
  n1: {
    neighbors: {},
    coordinate: geo,
    floor: { buildingCode: "WEH", level: "1" },
    id: "n1",
    roomName: "100 ?",
  },
};

async function writeRequired(dir: string, graphFile = "graph.json") {
  await writeFile(join(dir, "buildings.json"), JSON.stringify(buildings));
  await writeFile(join(dir, "placements.json"), JSON.stringify(placements));
  await writeFile(join(dir, "floorplans.json"), JSON.stringify(floorplans));
  await writeFile(join(dir, graphFile), JSON.stringify(graph));
}

test("loadFloorplansFromDir reads required files and treats printers as optional", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir);
    const files = await loadFloorplansFromDir(dir);
    expect(Object.keys(files.buildings)).toEqual(["WEH"]);
    expect(files.graph["n1"]?.roomName).toBe("100 ?");
    expect(files.floorplans["WEH"]?.["1"]?.["100 ?"]?.type).toBe("Room");
    expect(files.printers).toBeNull();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("accepts the S3 graph filename locally only when graph.json is missing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir, "all-graph.json");
    expect((await loadFloorplansFromDir(dir)).graph["n1"]?.roomName).toBe("100 ?");
    await writeFile(join(dir, "graph.json"), "{}");
    expect((await loadFloorplansFromDir(dir)).graph).toEqual({});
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
