import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { eateryTargets } from "./targets.ts";

const floorplanPath = new URL("../../../../../data/floorplans/floorplans.json", import.meta.url);

test("gives each concept a complete target", () => {
  expect(eateryTargets.size).toBeGreaterThan(0);
  for (const [conceptId, target] of eateryTargets) {
    expect(Number.isInteger(conceptId) && conceptId > 0).toBe(true);
    if ("outside" in target) {
      expect(Math.abs(target.outside.latitude - 40.44)).toBeLessThan(0.05);
      expect(Math.abs(target.outside.longitude + 79.94)).toBeLessThan(0.05);
    } else {
      expect(target.buildingCode).not.toBe("");
      expect(target.floorLevel).not.toBe("");
      expect(target.room).not.toBe("");
    }
  }
});

// The data/ directory is not checked in. When it is present (see populate:local), this checks
// the mapping against the real floorplan.
test.skipIf(!existsSync(floorplanPath))(
  "every mapped Room is exactly one Room in the current floorplan",
  () => {
    const floorplans: Record<string, Record<string, Record<string, { name: string }>>> = JSON.parse(
      readFileSync(floorplanPath, "utf8"),
    );
    const counts = new Map<string, number>();
    for (const [buildingCode, levels] of Object.entries(floorplans)) {
      for (const [floorLevel, rooms] of Object.entries(levels)) {
        for (const { name } of Object.values(rooms)) {
          const key = `${buildingCode}/${floorLevel}/${name}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    const problems: string[] = [];
    for (const [conceptId, target] of eateryTargets) {
      if ("outside" in target) continue;
      const key = `${target.buildingCode}/${target.floorLevel}/${target.room}`;
      const count = counts.get(key) ?? 0;
      if (count !== 1) problems.push(`${conceptId}: ${key} matches ${count} Rooms`);
    }
    expect(problems).toEqual([]);
  },
);
