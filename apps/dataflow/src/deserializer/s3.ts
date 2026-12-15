import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { S3Client } from "bun";
import {
  PRINTERS_KEY,
  type PrinterSnapshot,
  printersSchema,
} from "../scrapers/printers/printerSnapshot.ts";
import type { Env } from "./env.ts";
import {
  type BuildingsFile,
  buildingsSchema,
  type FloorplansFile,
  floorplansSchema,
  type GraphFile,
  graphSchema,
  type PlacementsFile,
  placementsSchema,
  type PoisFile,
  poisSchema,
} from "./schemas.ts";

/** Repo `data/floorplans` relative to this file (`apps/dataflow/src/deserializer`). */
export const DEFAULT_LOCAL_FLOORPLANS_DIR = join(
  import.meta.dirname,
  "../../../../data/floorplans",
);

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
  if (!(await localFileExists(path))) {
    throw new Error(`Missing local floorplan file: ${path}`);
  }
  return parse(JSON.parse(await readFile(path, "utf8")));
}

export interface FloorplanFiles {
  buildings: BuildingsFile;
  placements: PlacementsFile;
  floorplans: FloorplansFile;
  graph: GraphFile;
  pois: PoisFile;
  printers: PrinterSnapshot | null;
}

export async function loadPrinterSnapshot(
  readText: () => Promise<string>,
): Promise<PrinterSnapshot | null> {
  let text: string;
  try {
    text = await readText();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "NoSuchKey") return null;
    throw error;
  }
  return printersSchema.parse(JSON.parse(text));
}

async function loadLocalPrinterSnapshot(dir: string): Promise<PrinterSnapshot | null> {
  const path = join(dir, "printers.json");
  if (!(await localFileExists(path))) return null;
  return printersSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

async function loadLocalPois(dir: string): Promise<PoisFile> {
  const path = join(dir, "osm-pois.json");
  if (!(await localFileExists(path))) return {};
  return poisSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

export async function loadFloorplans(env: Env): Promise<FloorplanFiles> {
  const client = new S3Client({
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
    endpoint: endpointUrl(env.S3_ENDPOINT),
  });

  const buildings = await readJson(client, "floorplans/buildings.json", (data) =>
    buildingsSchema.parse(data),
  );
  const placements = await readJson(client, "floorplans/placements.json", (data) =>
    placementsSchema.parse(data),
  );
  const floorplans = await readJson(client, "floorplans/floorplans.json", (data) =>
    floorplansSchema.parse(data),
  );
  const graph = await readJson(client, "floorplans/all-graph.json", (data) =>
    graphSchema.parse(data),
  );
  const pois = await readJson(client, "floorplans/osm-pois.json", (data) => poisSchema.parse(data));
  const printers = await loadPrinterSnapshot(() => client.file(PRINTERS_KEY).text());

  return { buildings, placements, floorplans, graph, pois, printers };
}

/** Load floorplan JSON from a local directory (same filenames as under `floorplans/` in S3). */
export async function loadFloorplansFromDir(
  dir: string = DEFAULT_LOCAL_FLOORPLANS_DIR,
): Promise<FloorplanFiles> {
  const buildings = await readLocalJson(dir, "buildings.json", (data) =>
    buildingsSchema.parse(data),
  );
  const placements = await readLocalJson(dir, "placements.json", (data) =>
    placementsSchema.parse(data),
  );
  const floorplans = await readLocalJson(dir, "floorplans.json", (data) =>
    floorplansSchema.parse(data),
  );
  const graph = await readLocalJson(dir, "all-graph.json", (data) => graphSchema.parse(data));
  const pois = await loadLocalPois(dir);
  const printers = await loadLocalPrinterSnapshot(dir);

  return { buildings, placements, floorplans, graph, pois, printers };
}
