import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createS3Client, isMissingS3Object, type S3Env } from "../s3/client.ts";
import { readFloorplans } from "../schemas/floorplans.ts";
import { PRINTERS_KEY, type PrinterSnapshot, printersSchema } from "../schemas/printers.ts";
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

async function localFileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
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
  readJson: () => Promise<unknown>,
): Promise<PrinterSnapshot | null> {
  let data: unknown;
  try {
    data = await readJson();
  } catch (error) {
    if (isMissingS3Object(error)) return null;
    throw error;
  }
  return printersSchema.parse(data);
}

async function loadLocalPrinterSnapshot(dir: string): Promise<PrinterSnapshot | null> {
  const path = join(dir, "printers.json");
  if (!(await localFileExists(path))) return null;
  return printersSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

export async function loadFloorplans(env: S3Env): Promise<FloorplanFiles> {
  const { readJson } = createS3Client(env);
  const buildings = buildingsSchema.parse(await readJson("buildings.json"));
  const placements = placementsSchema.parse(await readJson("placements.json"));
  const floorplans = await readFloorplans(readJson);
  const graph = graphSchema.parse(await readJson("graph.json"));
  const printers = await loadPrinterSnapshot(() => readJson(PRINTERS_KEY));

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
