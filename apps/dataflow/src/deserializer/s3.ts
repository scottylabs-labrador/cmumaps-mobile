import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createS3Client, isMissingS3Object, type S3Env } from "../utils/s3.ts";
import { readFloorplans } from "../schemas/floorplans.ts";
import { PRINTERS_KEY, type PrinterSnapshot, printersSchema } from "../schemas/printers.ts";
import {
  BUILDINGS_FILE,
  type BuildingsFile,
  buildingsSchema,
  type FloorplansFile,
  GRAPH_FILE,
  type GraphFile,
  graphSchema,
  PLACEMENTS_FILE,
  type PlacementsFile,
  placementsSchema,
} from "../schemas/map.ts";

/** Repository data submodule, relative to `apps/dataflow/src/deserializer`. */
export const DEFAULT_LOCAL_FLOORPLANS_DIR = join(import.meta.dirname, "../../../../data");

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
  printers: PrinterSnapshot;
}

export async function loadPrinterSnapshot(
  readJson: () => Promise<unknown>,
): Promise<PrinterSnapshot> {
  let data: unknown;
  try {
    data = await readJson();
  } catch (error) {
    if (isMissingS3Object(error)) {
      throw new Error(`Missing required S3 object: ${PRINTERS_KEY}`, { cause: error });
    }
    throw error;
  }
  return printersSchema.parse(data);
}

export async function loadFloorplans(env: S3Env): Promise<FloorplanFiles> {
  const { readJson } = createS3Client(env);
  const buildings = buildingsSchema.parse(await readJson(BUILDINGS_FILE));
  const placements = placementsSchema.parse(await readJson(PLACEMENTS_FILE));
  const floorplans = await readFloorplans(readJson);
  const graph = graphSchema.parse(await readJson(GRAPH_FILE));
  const printers = await loadPrinterSnapshot(() => readJson(PRINTERS_KEY));

  return { buildings, placements, floorplans, graph, printers };
}

/** Load the local snapshot. */
export async function loadFloorplansFromDir(
  dir: string = DEFAULT_LOCAL_FLOORPLANS_DIR,
): Promise<FloorplanFiles> {
  const buildings = await readLocalJson(dir, BUILDINGS_FILE, (data) => buildingsSchema.parse(data));
  const placements = await readLocalJson(dir, PLACEMENTS_FILE, (data) =>
    placementsSchema.parse(data),
  );
  const floorplans = await readFloorplans((file) => readLocalJson(dir, file, (data) => data));
  const graph = await readLocalJson(dir, GRAPH_FILE, (data) => graphSchema.parse(data));
  const printers = await readLocalJson(dir, PRINTERS_KEY, (data) => printersSchema.parse(data));

  return { buildings, placements, floorplans, graph, printers };
}
