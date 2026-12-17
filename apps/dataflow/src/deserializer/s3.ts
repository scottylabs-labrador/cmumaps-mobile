import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { S3Client } from "bun";
import { isMissingS3Object, readFloorplans } from "../schemas/floorplans.ts";
import { PRINTERS_KEY, type PrinterSnapshot, printersSchema } from "../schemas/printers.ts";
import type { Env } from "./env.ts";
import {
  type BuildingsFile,
  buildingsSchema,
  type FloorplansFile,
  type GraphFile,
  graphSchema,
  type PlacementsFile,
  placementsSchema,
} from "../schemas/map.ts";

/** Repository data submodule, relative to `apps/dataflow/src/deserializer`. */
export const DEFAULT_LOCAL_FLOORPLANS_DIR = join(import.meta.dirname, "../../../../data");

function endpointUrl(endpoint: string): string {
  if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) {
    return endpoint;
  }
  return `https://${endpoint}`;
}

async function localFileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readJson<T>(client: S3Client, key: string, parse: (data: unknown) => T): Promise<T> {
  const text = await client.file(key).text();
  return parse(JSON.parse(text));
}

async function readLocalJson<T>(
  dir: string,
  name: string,
  parse: (data: unknown) => T,
): Promise<T> {
  const path = join(dir, name);
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (isMissingLocalFile(error)) {
      throw new Error(`Missing local floorplan file: ${path}`, { cause: error });
    }
    throw error;
  }
  return parse(JSON.parse(text));
}

const isMissingLocalFile = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

export interface FloorplanFiles {
  buildings: BuildingsFile;
  placements: PlacementsFile;
  floorplans: FloorplansFile;
  graph: GraphFile;
  printers: PrinterSnapshot | null;
}

export async function loadPrinterSnapshot(
  readText: () => Promise<string>,
): Promise<PrinterSnapshot | null> {
  let text: string;
  try {
    text = await readText();
  } catch (error) {
    if (isMissingS3Object(error)) return null;
    throw error;
  }
  return printersSchema.parse(JSON.parse(text));
}

async function loadLocalPrinterSnapshot(dir: string): Promise<PrinterSnapshot | null> {
  const path = join(dir, "printers.json");
  if (!(await localFileExists(path))) return null;
  return printersSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

export async function loadFloorplans(env: Env): Promise<FloorplanFiles> {
  const client = new S3Client({
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
    endpoint: endpointUrl(env.S3_ENDPOINT),
  });

  const buildings = await readJson(client, "buildings.json", (data) => buildingsSchema.parse(data));
  const placements = await readJson(client, "placements.json", (data) =>
    placementsSchema.parse(data),
  );
  const floorplans = await readFloorplans((file) => client.file(file).json());
  const graph = await readJson(client, "graph.json", (data) => graphSchema.parse(data));
  const printers = await loadPrinterSnapshot(() => client.file(PRINTERS_KEY).text());

  return { buildings, placements, floorplans, graph, printers };
}

/** Load the local snapshot. */
export async function loadFloorplansFromDir(
  dir: string = DEFAULT_LOCAL_FLOORPLANS_DIR,
): Promise<FloorplanFiles> {
  const buildings = await readLocalJson(dir, "buildings.json", (data) =>
    buildingsSchema.parse(data),
  );
  const placements = await readLocalJson(dir, "placements.json", (data) =>
    placementsSchema.parse(data),
  );
  const floorplans = await readFloorplans((file) => readLocalJson(dir, file, (data) => data));
  const graph = await readLocalJson(dir, "graph.json", (data) => graphSchema.parse(data));
  const printers = await loadLocalPrinterSnapshot(dir);

  return { buildings, placements, floorplans, graph, printers };
}
