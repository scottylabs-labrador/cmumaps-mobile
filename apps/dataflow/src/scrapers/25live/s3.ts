import { S3Client } from "bun";
import type { Inventory } from "../../schemas/roomspecs.ts";
import { snapshotObject } from "./output.ts";

export async function publishS3(env: Record<string, string | undefined>, inventory: Inventory) {
  const { S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET } = env;
  if (!S3_ENDPOINT || !S3_ACCESS_KEY || !S3_SECRET_KEY || !S3_BUCKET) {
    throw new Error("S3 mode requires S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, and S3_BUCKET.");
  }
  try {
    const endpoint = new URL(S3_ENDPOINT.includes("://") ? S3_ENDPOINT : `https://${S3_ENDPOINT}`);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) throw new Error();
    const client = new S3Client({
      endpoint: endpoint.href,
      bucket: S3_BUCKET,
      accessKeyId: S3_ACCESS_KEY,
      secretAccessKey: S3_SECRET_KEY,
    });
    const { key, body, type } = snapshotObject(inventory);
    await client.write(key, body, { type });
  } catch {
    throw new Error("Could not publish the 25Live snapshot to S3.");
  }
}
