import { S3Client } from "bun";
import type { Env } from "../deserializer/env.ts";
import {
  buildingsSchema,
  floorplansSchema,
  graphSchema,
  placementsSchema,
} from "../schemas/map.ts";
import { PRINTERS_KEY, printersSchema } from "../schemas/printers.ts";

interface SnapshotSource {
  /** Object key in the S3 bucket. */
  key: string;
  /** File name at the root of the data repository. */
  path: string;
  /** Throws when the JSON is not a valid file of this kind. */
  validate: (data: unknown) => void;
  /** A missing optional file leaves the repository copy untouched. */
  optional: boolean;
}

export interface SnapshotFile {
  path: string;
  bytes: Uint8Array;
}

export const SNAPSHOT_SOURCES: readonly SnapshotSource[] = [
  {
    key: "floorplans/buildings.json",
    path: "buildings.json",
    validate: (data) => buildingsSchema.parse(data),
    optional: false,
  },
  {
    key: "floorplans/placements.json",
    path: "placements.json",
    validate: (data) => placementsSchema.parse(data),
    optional: false,
  },
  {
    key: "floorplans/floorplans.json",
    path: "floorplans.json",
    validate: (data) => floorplansSchema.parse(data),
    optional: false,
  },
  {
    key: "floorplans/all-graph.json",
    path: "all-graph.json",
    validate: (data) => graphSchema.parse(data),
    optional: false,
  },
  {
    key: PRINTERS_KEY,
    path: "printers.json",
    validate: (data) => printersSchema.parse(data),
    optional: true,
  },
];

/** Reads one object as raw bytes. */
export type ReadObject = (key: string) => Promise<Uint8Array>;

function endpointUrl(endpoint: string): string {
  return endpoint.startsWith("http://") || endpoint.startsWith("https://")
    ? endpoint
    : `https://${endpoint}`;
}

export function s3Reader(env: Env): ReadObject {
  const client = new S3Client({
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
    endpoint: endpointUrl(env.S3_ENDPOINT),
  });
  return (key) => client.file(key).bytes();
}

function isMissingObject(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "NoSuchKey";
}

/**
 * Reads every snapshot file from the bucket and validates it. The raw bytes are kept as
 * published so the repository mirrors S3 exactly. Nothing is returned unless all files are valid.
 */
export async function readSnapshotFiles(read: ReadObject): Promise<SnapshotFile[]> {
  const files: SnapshotFile[] = [];
  for (const source of SNAPSHOT_SOURCES) {
    let bytes: Uint8Array;
    try {
      bytes = await read(source.key);
    } catch (error) {
      if (source.optional && isMissingObject(error)) {
        console.log(`${source.key} is not in the bucket, leaving ${source.path} untouched`);
        continue;
      }
      throw error;
    }
    try {
      source.validate(JSON.parse(new TextDecoder().decode(bytes)));
    } catch (error) {
      throw new Error(`Invalid ${source.key}`, { cause: error });
    }
    files.push({ path: source.path, bytes });
  }
  return files;
}
