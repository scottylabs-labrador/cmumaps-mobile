import { FLOOR_LEVEL_ORDER } from "@cmumaps/common";
import { z } from "zod";
import { TWENTY_FIVE_LIVE_ROOMS_KEY, twentyFiveLiveRoomsSchema } from "../schemas/25live-rooms.ts";
import {
  EATERIES_KEY,
  EATERY_MENUS_KEY,
  EATERY_TARGETS_KEY,
  eateriesSchema,
  eateryMenusSchema,
  eateryTargetsSchema,
} from "../schemas/eateries.ts";
import { joinFloorplans, OUTLINES_FILE, ROOMS_FILE } from "../schemas/floorplans.ts";
import {
  BUILDINGS_FILE,
  buildingsSchema,
  CONNECTIONS_FILE,
  connectionsSchema,
  floorplanMetadataSchema,
  floorplanOutlinesSchema,
  GRAPH_FILE,
  graphSchema,
  PLACEMENTS_FILE,
  placementsSchema,
  ROOM_TYPES_FILE,
  roomTypesSchema,
} from "../schemas/map.ts";
import { PRINTERS_KEY, printersSchema } from "../schemas/printers.ts";
import { RESERVATIONS_KEY, reservationsSchema } from "../schemas/reservations.ts";
import { SHUTTLES_KEY, shuttleStaticSchema } from "../schemas/shuttles.ts";
import { STELLIC_COURSES_KEY, stellicCoursesSchema } from "../schemas/stellic-courses.ts";
import {
  TARTANCONNECT_EVENTS_KEY,
  tartanConnectEventsSchema,
} from "../schemas/tartanconnect-events.ts";

interface SnapshotSource {
  /** File name shared by the S3 bucket root and the data repository root. */
  key: string;
  schema: z.ZodType;
  /** Rejects unknown floor keys and writes each building's floors in FLOOR_LEVEL_ORDER. */
  floorOrdered?: boolean;
}

export interface SnapshotFile {
  path: string;
  bytes: Uint8Array;
}

export const SNAPSHOT_SOURCES: readonly SnapshotSource[] = [
  { key: TWENTY_FIVE_LIVE_ROOMS_KEY, schema: twentyFiveLiveRoomsSchema },
  { key: BUILDINGS_FILE, schema: buildingsSchema },
  { key: CONNECTIONS_FILE, schema: connectionsSchema },
  { key: EATERIES_KEY, schema: eateriesSchema },
  { key: EATERY_MENUS_KEY, schema: eateryMenusSchema },
  { key: EATERY_TARGETS_KEY, schema: eateryTargetsSchema },
  { key: GRAPH_FILE, schema: graphSchema },
  { key: OUTLINES_FILE, schema: floorplanOutlinesSchema, floorOrdered: true },
  { key: PLACEMENTS_FILE, schema: placementsSchema, floorOrdered: true },
  { key: PRINTERS_KEY, schema: printersSchema },
  { key: RESERVATIONS_KEY, schema: reservationsSchema },
  { key: ROOM_TYPES_FILE, schema: roomTypesSchema },
  { key: ROOMS_FILE, schema: floorplanMetadataSchema, floorOrdered: true },
  { key: SHUTTLES_KEY, schema: shuttleStaticSchema },
  { key: STELLIC_COURSES_KEY, schema: stellicCoursesSchema },
  { key: TARTANCONNECT_EVENTS_KEY, schema: tartanConnectEventsSchema },
];

/** Reads one object as raw bytes. */
export type ReadObject = (key: string) => Promise<Uint8Array>;

const decoder = new TextDecoder();
const encoder = new TextEncoder();
const decode = (bytes: Uint8Array): unknown => JSON.parse(decoder.decode(bytes));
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

type SchemaHint = z.core.$ZodType;

function resolveSchema(schema: SchemaHint | undefined, value: object): SchemaHint | undefined {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    return resolveSchema(schema.unwrap(), value);
  }
  if (schema instanceof z.ZodUnion) {
    const branch = schema.options.find((option) => z.safeParse(option, value).success);
    return resolveSchema(branch, value);
  }
  return schema;
}

/** Uses schemas for ordering only. Serializes the original values, including untyped fields. */
function format(data: unknown, { schema, floorOrdered }: SnapshotSource): Uint8Array {
  const floorMaps = floorOrdered ? new Set(Object.values(data as Record<string, object>)) : null;
  const schemas = new WeakMap<object, SchemaHint>();
  function track(value: unknown, hint: SchemaHint | undefined) {
    if (hint && value !== null && typeof value === "object") schemas.set(value, hint);
  }
  track(data, schema);

  const json = JSON.stringify(
    data,
    (_key, value: unknown) => {
      if (value === null || typeof value !== "object") return value;
      const hint = resolveSchema(schemas.get(value), value);
      if (Array.isArray(value)) {
        if (hint instanceof z.ZodArray) {
          for (const entry of value) track(entry, hint.element);
        }
        return value;
      }
      const record = value as Record<string, unknown>;
      let ordered = Object.keys(record).sort();
      if (hint instanceof z.ZodObject) {
        const shape = hint.shape;
        const declared = Object.keys(shape).filter((key) => Object.hasOwn(record, key));
        ordered = [...declared, ...ordered.filter((key) => !Object.hasOwn(shape, key))];
        for (const key of declared) track(record[key], shape[key]);
      } else if (hint instanceof z.ZodRecord) {
        for (const key of ordered) track(record[key], hint.valueType);
      }
      if (floorMaps?.has(value)) {
        const levels = FLOOR_LEVEL_ORDER.filter((floor) => Object.hasOwn(value, floor));
        // A normal object would move numeric keys to the front, even if inserted last.
        return new Proxy(value, { ownKeys: () => levels });
      }
      return Object.fromEntries(ordered.map((key) => [key, record[key]]));
    },
    2,
  );
  return encoder.encode(`${json}\n`);
}

/** Validates all files and formats their JSON for the data repository. */
export async function readSnapshotFiles(read: ReadObject): Promise<SnapshotFile[]> {
  const dataByKey = new Map<string, unknown>();
  for (const { key, schema, floorOrdered } of SNAPSHOT_SOURCES) {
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
      // joinFloorplans validates these two files together below.
      if (key !== ROOMS_FILE && key !== OUTLINES_FILE) schema.parse(data);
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
  return SNAPSHOT_SOURCES.map((source) => ({
    path: source.key,
    bytes: format(dataByKey.get(source.key), source),
  }));
}
