import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, test } from "vite-plus/test";
import { readRoomMetadata, ROOMS_FILE } from "../../schemas/floorplans.ts";
import { EATERY_TARGETS_KEY, loadEateryTargets } from "./targets.ts";

const dataDir = new URL("../../../../../data/", import.meta.url);

const indoor = { buildingCode: "CUC", floorLevel: "2", room: "233" };
const outdoor = { outside: { latitude: 40.44, longitude: -79.94 } };

test("loads both target formats by numeric concept ID", async () => {
  const targets = await loadEateryTargets(async (key) => {
    expect(key).toBe(EATERY_TARGETS_KEY);
    return { 1: indoor, 2: outdoor };
  });
  expect([...targets]).toEqual([
    [1, indoor],
    [2, outdoor],
  ]);
});

test("rejects missing, empty, and invalid target files", async () => {
  await expect(loadEateryTargets(() => Promise.reject(new Error("not found")))).rejects.toThrow(
    "eatery-targets.json",
  );
  for (const invalid of [
    {},
    { "01": indoor },
    { "9007199254740993": indoor },
    { 1: { ...indoor, room: "" } },
    { 1: { outside: { latitude: 91, longitude: 0 } } },
    { 1: { ...indoor, ...outdoor } },
  ]) {
    await expect(loadEateryTargets(async () => invalid)).rejects.toThrow("eatery-targets.json");
  }
});

// The data submodule may not be initialized in CI.
test.skipIf(![ROOMS_FILE, EATERY_TARGETS_KEY].every((file) => existsSync(new URL(file, dataDir))))(
  "every mapped Room is exactly one Room in the current floorplan",
  async () => {
    const readJson = async (file: string) =>
      JSON.parse(await readFile(new URL(file, dataDir), "utf8"));
    const floorplans = await readRoomMetadata(readJson);
    const counts = new Map<string, number>();
    for (const [buildingCode, levels] of Object.entries(floorplans)) {
      for (const [floorLevel, rooms] of Object.entries(levels)) {
        for (const name of Object.keys(rooms)) {
          const key = `${buildingCode}/${floorLevel}/${name}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    const problems: string[] = [];
    for (const [conceptId, target] of await loadEateryTargets(readJson)) {
      if ("outside" in target) continue;
      const key = `${target.buildingCode}/${target.floorLevel}/${target.room}`;
      const count = counts.get(key) ?? 0;
      if (count !== 1) problems.push(`${conceptId}: ${key} matches ${count} Rooms`);
    }
    expect(problems).toEqual([]);
  },
);
