import { createS3Client, readS3Env } from "../../s3/client.ts";
import type { Inventory } from "../../schemas/roomspecs.ts";
import { snapshotObject } from "./output.ts";

export async function publishS3(env: Record<string, string | undefined>, inventory: Inventory) {
  const config = readS3Env(env);
  try {
    const { writeJson } = createS3Client(config);
    const { key, body } = snapshotObject(inventory);
    await writeJson(key, body);
  } catch {
    throw new Error("Could not publish the 25Live snapshot to S3.");
  }
}
