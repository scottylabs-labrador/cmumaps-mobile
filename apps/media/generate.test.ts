import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { generatePhotos } from "./generate.ts";

test("generates stable paths for exact building and room keys and versions changed bytes", async () => {
  const base = await mkdtemp(join(tmpdir(), "cmumaps-media-"));
  const source = join(base, "source");
  const output = join(base, "site");
  const building = join(source, "CUC");
  try {
    await mkdir(building, { recursive: true });
    await expect(generatePhotos(source, output)).rejects.toThrow("No photos found");
    await writeFile(join(building, "CUC.jpg"), "building");
    await writeFile(join(building, "233 B.jpg"), "room");
    await writeFile(join(building, "private.txt"), "not a photo");
    const manifest = await generatePhotos(source, output);
    expect(Object.keys(manifest.buildings)).toEqual(["CUC"]);
    expect(Object.keys(manifest.rooms["CUC"] ?? {})).toEqual(["233 B"]);
    expect(await readFile(join(output, manifest.rooms["CUC"]?.["233 B"] ?? ""), "utf8")).toBe(
      "room",
    );
    expect(await generatePhotos(source, join(base, "other-site"))).toEqual(manifest);
    await writeFile(join(building, "233 B.jpg"), "new room");
    const updated = await generatePhotos(source, join(base, "updated"));
    expect(updated.rooms["CUC"]?.["233 B"]).not.toBe(manifest.rooms["CUC"]?.["233 B"]);
    expect(updated.buildings).toEqual(manifest.buildings);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
