import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { roomSpecsSchema } from "../../schemas/roomspecs.ts";
import { isSignedIn } from "./browser.ts";
import { parseInventory } from "./inventory.ts";
import { snapshotObject, writeLocal } from "./output.ts";

const room = {
  space_id: 2,
  space_name: "Test 2",
  formal_name: "",
  building_name: "",
  max_capacity: 100,
  layout: { layout_id: 1, layout_name: "Test", layout_capacity: 50, default_layout: "T" },
  feature: null,
  comments: "not an inventory field",
};

test("validates and sorts locations, preserving optional values and source capacities", () => {
  const result = parseInventory({
    spaces: {
      count: 2,
      space: [room, { ...room, space_id: 1, max_capacity: 0, layout: [] }],
    },
  });
  expect(result.entries.map((entry) => entry.space_id)).toEqual([1, 2]);
  expect(result.entries[0]).toMatchObject({ max_capacity: 0, layout: [] });
  expect(result.entries[1]).toMatchObject({
    formal_name: "",
    max_capacity: 100,
    layout: [room.layout],
    feature: [],
    category: [],
  });
  expect(result.entries[1]).not.toHaveProperty("comments");
});

test("refuses empty, malformed, truncated and duplicate inventories", () => {
  for (const input of [
    { spaces: { space: [] } },
    { spaces: { space: [{ ...room, max_capacity: -1 }] } },
    { spaces: { space: [room], count: 2 } },
    { spaces: { space: [room, room] } },
  ]) {
    expect(() => parseInventory(input)).toThrow();
  }
});

test("distinguishes authenticated status from anonymous and unrecognized responses", () => {
  expect(isSignedIn({ login_response: { login: { success: "T" } } })).toBe(true);
  expect(
    isSignedIn({
      login_remote: {
        login: { login_url: "https://25live.collegenet.com/25live/data/cmu/run/login.shibboleth" },
      },
    }),
  ).toBe(false);
  expect(() => isSignedIn({ login_response: { login: { success: "F" } } })).toThrow();
});

test("local output replaces the old snapshot and removes temporary files on failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cmumaps-test-"));
  try {
    const inventory = parseInventory({ spaces: { space: [room] } });
    const path = join(dir, "inventory.json");
    await writeFile(path, "old");
    await writeLocal(path, inventory);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(inventory);
    await expect(writeLocal(dir, inventory)).rejects.toThrow();
    expect(await readdir(dir)).toEqual(["inventory.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("S3 snapshot uses the fixed bucket key and minified JSON", () => {
  const inventory = parseInventory({ spaces: { space: [room] } });
  const { key, body, type } = snapshotObject(inventory);
  expect(key).toBe("roomspecs.json");
  expect(type).toBe("application/json");
  expect(body).not.toMatch(/\n|": /);
  expect(roomSpecsSchema.parse(JSON.parse(body))).toEqual(inventory);
});
