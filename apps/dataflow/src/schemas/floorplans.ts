import {
  type FloorplanMetadataFile,
  floorplanMetadataSchema,
  floorplanOutlinesSchema,
  type FloorplansFile,
} from "./map.ts";

export const ROOMS_FILE = "rooms.json";
export const OUTLINES_FILE = "outlines.json";

export const isMissingS3Object = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "NoSuchKey";

type RoomTree<T> = Record<string, Record<string, Record<string, T>>>;

function mapRooms<T, U>(
  tree: RoomTree<T>,
  map: (room: T, building: string, floor: string, name: string) => U,
): RoomTree<U> {
  return Object.fromEntries(
    Object.entries(tree).map(([building, floors]) => [
      building,
      Object.fromEntries(
        Object.entries(floors).map(([floor, rooms]) => [
          floor,
          Object.fromEntries(
            Object.entries(rooms).map(([name, room]) => [name, map(room, building, floor, name)]),
          ),
        ]),
      ),
    ]),
  );
}

export function joinFloorplans(metadata: unknown, outlines: unknown): FloorplansFile {
  const rooms = floorplanMetadataSchema.parse(metadata);
  const shapes = floorplanOutlinesSchema.parse(outlines);
  for (const [building, floors] of Object.entries(shapes)) {
    for (const [floor, entries] of Object.entries(floors)) {
      for (const name of Object.keys(entries)) {
        if (!Object.hasOwn(rooms[building]?.[floor] ?? {}, name)) {
          throw new Error(`Floorplan outline has no room metadata: ${building}/${floor}/${name}`);
        }
      }
    }
  }
  return mapRooms(rooms, (room, building, floor, name) => {
    const entries = shapes[building]?.[floor];
    const outline = entries && Object.hasOwn(entries, name) ? entries[name] : undefined;
    if (!outline) throw new Error(`Missing floorplan outline: ${building}/${floor}/${name}`);
    return { ...room, ...outline };
  });
}

export const readRoomMetadata = async (
  read: (file: string) => Promise<unknown>,
): Promise<FloorplanMetadataFile> => floorplanMetadataSchema.parse(await read(ROOMS_FILE));

export async function readFloorplans(
  read: (file: string) => Promise<unknown>,
): Promise<FloorplansFile> {
  return joinFloorplans(await read(ROOMS_FILE), await read(OUTLINES_FILE));
}
