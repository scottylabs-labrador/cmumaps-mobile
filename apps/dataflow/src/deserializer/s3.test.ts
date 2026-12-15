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
      r1: {
        name: "100",
        labelPosition: geo,
        type: "Room",
        id: "r1",
        floor: { buildingCode: "WEH", level: "1" },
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
    roomId: "r1",
  },
};

async function writeRequired(dir: string) {
  await writeFile(join(dir, "buildings.json"), JSON.stringify(buildings));
  await writeFile(join(dir, "placements.json"), JSON.stringify(placements));
  await writeFile(join(dir, "floorplans.json"), JSON.stringify(floorplans));
  await writeFile(join(dir, "all-graph.json"), JSON.stringify(graph));
}

test("loadFloorplansFromDir reads required files and treats pois/printers as optional", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir);
    const files = await loadFloorplansFromDir(dir);
    expect(Object.keys(files.buildings)).toEqual(["WEH"]);
    expect(Object.keys(files.graph)).toEqual(["n1"]);
    expect(files.pois).toEqual({});
    expect(files.printers).toBeNull();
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

test("loadFloorplansFromDir loads optional osm-pois when present", async () => {
  const dir = await mkdtemp(join(tmpdir(), "floorplans-"));
  try {
    await writeRequired(dir);
    await writeFile(
      join(dir, "osm-pois.json"),
      JSON.stringify({
        p1: {
          poiId: "p1",
          type: "Water Fountain",
          latitude: geo.latitude,
          longitude: geo.longitude,
        },
      }),
    );
    const files = await loadFloorplansFromDir(dir);
    expect(files.pois["p1"]?.type).toBe("Water Fountain");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
