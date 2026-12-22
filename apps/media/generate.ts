import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function generatePhotos(source: string, output: string) {
  const buildings: Record<string, string> = Object.create(null);
  const rooms: Record<string, Record<string, string>> = Object.create(null);
  const target = join(output, "photos");
  await mkdir(target, { recursive: true });

  for (const building of (await readdir(source, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    for (const file of (await readdir(join(source, building), { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(".jpg"))
      .map((entry) => entry.name)
      .sort()) {
      const name = file.slice(0, -4);
      const bytes = await readFile(join(source, building, file));
      const filename = `${createHash("sha256").update(bytes).digest("hex")}.jpg`;
      await writeFile(join(target, filename), bytes);
      const url = `/photos/${filename}`;
      if (name === building) buildings[building] = url;
      else (rooms[building] ??= Object.create(null))[name] = url;
    }
  }
  if (Object.keys(buildings).length + Object.keys(rooms).length === 0) {
    throw new Error(`No photos found in ${source}`);
  }
  const manifest = { version: 1, buildings, rooms };
  await writeFile(join(output, "manifest.json"), JSON.stringify(manifest) + "\n");
  return manifest;
}

if (import.meta.main) {
  const [, , source, output] = process.argv;
  if (!source || !output) throw new Error("Usage: bun generate.ts <photo root> <output>");
  await generatePhotos(source, output);
}
