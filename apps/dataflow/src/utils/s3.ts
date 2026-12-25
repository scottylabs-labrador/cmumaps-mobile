import { Buffer } from "node:buffer";

export {
  createS3Client,
  isMissingS3Object,
  readS3Env,
  type S3Env,
} from "@cmumaps/common/src/s3.ts";

export interface JsonStore {
  writeJson: (key: string, body: string) => Promise<unknown>;
  readBytes: (key: string) => Promise<Uint8Array>;
}

/** Uploads `value` as minified JSON, then reads the object back and checks the bytes match. */
export async function writeJsonVerified(store: JsonStore, key: string, value: unknown) {
  const body = JSON.stringify(value);
  await store.writeJson(key, body);
  const uploaded = await store.readBytes(key);
  if (!Buffer.from(uploaded).equals(Buffer.from(body))) {
    throw new Error(`Read-back verification failed for ${key}`);
  }
}
