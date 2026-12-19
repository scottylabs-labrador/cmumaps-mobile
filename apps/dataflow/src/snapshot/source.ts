import { FLOOR_LEVEL_ORDER } from "@cmumaps/common";
import { S3Client } from "bun";
import type { Env } from "../deserializer/env.ts";
import { joinFloorplans, OUTLINES_FILE, ROOMS_FILE } from "../schemas/floorplans.ts";
import { buildingsSchema, graphSchema, placementsSchema } from "../schemas/map.ts";
import { PRINTERS_KEY, printersSchema } from "../schemas/printers.ts";
import { ROOM_SPECS_KEY, roomSpecsSchema } from "../schemas/roomspecs.ts";

interface SnapshotSource {
  /** File name shared by the S3 bucket root and the data repository root. */
  key: string;
  /** Room metadata and outlines are validated together by joinFloorplans. */
  validate?: (data: unknown) => void;
  /** Rejects unknown floor keys and writes each building's floors in FLOOR_LEVEL_ORDER. */
  floorOrdered?: boolean;
}

export interface SnapshotFile {
  path: string;
  bytes: Uint8Array;
}

export const SNAPSHOT_SOURCES: readonly SnapshotSource[] = [
  {
    key: "buildings.json",
    validate: (data) => buildingsSchema.parse(data),
  },
  {
    key: "graph.json",
    validate: (data) => graphSchema.parse(data),
  },
  { key: OUTLINES_FILE, floorOrdered: true },
  {
    key: "placements.json",
    validate: (data) => placementsSchema.parse(data),
    floorOrdered: true,
  },
  {
    key: PRINTERS_KEY,
    validate: (data) => printersSchema.parse(data),
  },
  { key: ROOMS_FILE, floorOrdered: true },
  {
    key: ROOM_SPECS_KEY,
    validate: (data) => roomSpecsSchema.parse(data),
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

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const decode = (bytes: Uint8Array): unknown => JSON.parse(decoder.decode(bytes));
const format = (data: unknown) => encoder.encode(`${JSON.stringify(data, null, 2)}\n`);
const knownFloorLevels = new Set(FLOOR_LEVEL_ORDER);

function checkFloorKeys(path: string, data: unknown): void {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return;
  for (const [building, floors] of Object.entries(data)) {
    if (floors === null || typeof floors !== "object" || Array.isArray(floors)) continue;
    for (const floor of Object.keys(floors)) {
      if (!knownFloorLevels.has(floor)) {
        throw new Error(`${path}: unlisted floor ${building}/${floor}`);
      }
    }
  }
}

/** Formats a validated building-to-floor map without changing its values. */
function formatFloorSnapshot(data: unknown): Uint8Array {
  const floorMaps = data as Record<string, object>;
  return format(
    Object.fromEntries(
      Object.entries(floorMaps).map(([building, floors]) => {
        const ordered = FLOOR_LEVEL_ORDER.filter((floor) => Object.hasOwn(floors, floor));

        // A normal object would move numeric keys to the front, even if inserted last.
        return [building, new Proxy(floors, { ownKeys: () => ordered })];
      }),
    ),
  );
}

/** Validates all files and formats their JSON for the data repository. */
export async function readSnapshotFiles(read: ReadObject): Promise<SnapshotFile[]> {
  const dataByKey = new Map<string, unknown>();
  for (const { key, validate, floorOrdered } of SNAPSHOT_SOURCES) {
    let bytes: Uint8Array;
    try {
      bytes = await read(key);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Cannot read ${key}: ${reason}`, { cause: error });
    }
    let data: unknown;
    try {
      data = decode(bytes);
      validate?.(data);
    } catch (error) {
      throw new Error(`Invalid ${key}`, { cause: error });
    }
    if (floorOrdered) checkFloorKeys(key, data);
    dataByKey.set(key, data);
  }
  try {
    joinFloorplans(dataByKey.get(ROOMS_FILE), dataByKey.get(OUTLINES_FILE));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot validate room snapshot: ${reason}`, { cause: error });
  }
  return SNAPSHOT_SOURCES.map(({ key, floorOrdered }) => {
    const data = dataByKey.get(key);
    return { path: key, bytes: floorOrdered ? formatFloorSnapshot(data) : format(data) };
  });
}
