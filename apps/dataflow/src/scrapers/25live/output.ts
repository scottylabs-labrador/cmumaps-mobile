import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Inventory, ROOM_SPECS_KEY } from "../../schemas/roomspecs.ts";

export const filename = ROOM_SPECS_KEY;

export function snapshotObject(inventory: Inventory) {
  return { key: filename, body: JSON.stringify(inventory), type: "application/json" };
}

export async function writeLocal(path: string, inventory: Inventory) {
  const temp = join(dirname(path), `.25live-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, `${JSON.stringify(inventory, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}
