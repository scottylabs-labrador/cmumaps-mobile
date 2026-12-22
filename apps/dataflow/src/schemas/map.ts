import { z } from "zod";

export const BUILDINGS_FILE = "buildings.json";
export const CONNECTIONS_FILE = "connections.json";
export const GRAPH_FILE = "graph.json";
export const PLACEMENTS_FILE = "placements.json";
export const ROOM_TYPES_FILE = "room-types.json";

const geoCoordinate = z.strictObject({
  latitude: z.number(),
  longitude: z.number(),
});

const localPosition = z.strictObject({
  x: z.number(),
  y: z.number(),
});

const floorRef = z.strictObject({
  buildingCode: z.string(),
  level: z.string(),
});

export const buildingsSchema = z.record(
  z.string(),
  z.strictObject({
    name: z.string(),
    osmId: z.string(),
    floors: z.array(z.string()),
    defaultFloor: z.string(),
    labelPosition: geoCoordinate,
    shapes: z.array(z.array(geoCoordinate)),
    hitbox: z.array(geoCoordinate).nullable(),
    fmsId: z.number().nullish(),
    code: z.string().nullish(),
    entrances: z.array(z.string()).nullish(),
    defaultOrdinal: z.number().int().nullish(),
  }),
);

export const placementsSchema = z.record(
  z.string(),
  z.record(
    z.string(),
    z.strictObject({
      geoCenter: geoCoordinate,
      scale: z.number(),
      angle: z.number(),
      localCenter: localPosition,
    }),
  ),
);

const roomMetadataSchema = z.strictObject({
  labelPosition: geoCoordinate,
  type: z.string(),
  aliases: z.array(z.string()).nullish(),
  displayAlias: z.string().min(1).optional(),
});

export const roomTypesSchema = z.record(z.string().min(1), z.array(z.string())).refine(
  (mapping) => {
    const descriptions = Object.values(mapping).flat();
    return new Set(descriptions).size === descriptions.length;
  },
  { message: "Each FMS description must map to only one room type" },
);

const roomOutlineSchema = z.strictObject({
  coordinates: z.array(z.array(geoCoordinate)),
});

const roomSchema = roomMetadataSchema.extend(roomOutlineSchema.shape);

export const floorplanMetadataSchema = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string().min(1), roomMetadataSchema)),
);

export const floorplanOutlinesSchema = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string().min(1), roomOutlineSchema)),
);

export const graphSchema = z.record(
  z.string(),
  z.strictObject({
    neighbors: z.record(
      z.string(),
      z.strictObject({
        dist: z.number(),
        toFloorInfo: z.record(z.string(), z.unknown()).nullish(),
      }),
    ),
    coordinate: geoCoordinate,
    floor: floorRef,
    id: z.string(),
    pos: localPosition.nullish(),
    roomName: z.string().min(1).nullish(),
  }),
);

export const connectionsSchema = z.array(
  z.strictObject({
    room1: z.string().min(1),
    room2: z.string().min(1),
    type: z.string().min(1).nullable(),
  }),
);

export type BuildingsFile = z.infer<typeof buildingsSchema>;
export type PlacementsFile = z.infer<typeof placementsSchema>;
export type FloorplansFile = Record<string, Record<string, Record<string, RoomFile>>>;
export type FloorplanMetadataFile = z.infer<typeof floorplanMetadataSchema>;
export type GraphFile = z.infer<typeof graphSchema>;
export type RoomFile = z.infer<typeof roomSchema>;
