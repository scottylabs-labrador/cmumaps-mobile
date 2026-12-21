import { z } from "zod";

export const TWENTY_FIVE_LIVE_ROOMS_KEY = "25live-rooms.json";

const buildingTarget = z
  .strictObject({
    buildingCode: z.string().min(1),
    floorLevel: z.string().min(1).nullable(),
    roomId: z.string().min(1).nullable(),
  })
  .refine(({ floorLevel, roomId }) => roomId === null || floorLevel !== null);

const coordinateTarget = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const room = z.strictObject({
  mapTarget: z.union([buildingTarget, coordinateTarget]),
  space_name: z.string().min(1),
  formal_name: z.string(),
  partition_id: z.union([z.number().int(), z.literal("")]),
  partition_name: z.string(),
  max_capacity: z.number().int().nonnegative(),
  waitlist: z.string(),
  always_shared: z.enum(["T", "F"]),
  building_id: z.union([z.number().int(), z.literal("")]).optional(),
  building_name: z.string().optional(),
  last_mod_dt: z.iso.datetime({ offset: true }).optional(),
  last_mod_user: z.string().optional(),
  fill_ratio: z.union([z.number(), z.literal("")]).optional(),
  crc: z.string().optional(),
  status: z.string().optional(),
  assign_buffer: z
    .strictObject({
      assign_buffer_perm: z.string(),
      assign_buffer_duration: z.string(),
    })
    .optional(),
});

export const twentyFiveLiveSpaceSourceSchema = room
  .omit({ mapTarget: true })
  .extend({ space_id: z.number().int().positive() })
  .strip();

export const twentyFiveLiveRoomsSchema = z
  .record(z.string().regex(/^[1-9]\d*$/), room)
  .refine((rooms) => Object.keys(rooms).length > 0);
