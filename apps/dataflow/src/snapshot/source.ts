import { S3Client } from "bun";
import type { Env } from "../deserializer/env.ts";
import {
  isMissingS3Object,
  joinFloorplans,
  OUTLINES_FILE,
  ROOMS_FILE,
} from "../schemas/floorplans.ts";
import { buildingsSchema, graphSchema, placementsSchema } from "../schemas/map.ts";
import { PRINTERS_KEY, printersSchema } from "../schemas/printers.ts";

interface SnapshotSource {
  /** File name shared by the S3 bucket root and the data repository root. */
  key: string;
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
    key: "buildings.json",
    validate: (data) => buildingsSchema.parse(data),
    optional: false,
  },
  {
    key: "placements.json",
    validate: (data) => placementsSchema.parse(data),
    optional: false,
  },
  {
    key: "graph.json",
    validate: (data) => graphSchema.parse(data),
    optional: false,
  },
  {
    key: PRINTERS_KEY,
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

const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

async function readRoomSnapshot(read: ReadObject): Promise<SnapshotFile[]> {
  try {
    const rooms = await read(ROOMS_FILE);
    const outlines = await read(OUTLINES_FILE);
    joinFloorplans(decode(rooms), decode(outlines));
    return [
      { path: ROOMS_FILE, bytes: rooms },
      { path: OUTLINES_FILE, bytes: outlines },
    ];
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read room snapshot: ${reason}`, { cause: error });
  }
}

/** Validates all files and preserves their published bytes. */
export async function readSnapshotFiles(read: ReadObject): Promise<SnapshotFile[]> {
  const files = await readRoomSnapshot(read);
  for (const { key, optional, validate } of SNAPSHOT_SOURCES) {
    let bytes: Uint8Array;
    try {
      bytes = await read(key);
    } catch (error) {
      if (optional && isMissingS3Object(error)) {
        console.log(`${key} is not in the bucket, leaving the repository copy untouched`);
        continue;
      }
      throw error;
    }
    try {
      validate(decode(bytes));
    } catch (error) {
      throw new Error(`Invalid ${key}`, { cause: error });
    }
    files.push({ path: key, bytes });
  }
  return files;
}
