import { z } from "zod";

export const TWENTY_FIVE_LIVE_ROOMS_KEY = "25live-rooms.json";

const positiveId = z.number().int().positive();
const nonNegativeInt = z.number().int().nonnegative();
const intOrEmpty = z.union([z.number().int(), z.literal("")]);
const numberOrEmpty = z.union([z.number(), z.literal("")]);

function records<T extends z.ZodType>(schema: T) {
  return z
    .union([z.array(schema), schema])
    .nullish()
    .transform((value) => {
      if (value == null) return [];
      return Array.isArray(value) ? value : [value];
    });
}

function optionalRecords<T extends z.ZodType>(schema: T) {
  return z
    .union([z.array(schema), schema])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      return Array.isArray(value) ? value : [value];
    });
}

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

const categoryItem = z.strictObject({
  category_id: positiveId,
  category_name: z.string(),
  category_defn_state: z.number().int().optional(),
  crc: z.string().optional(),
  status: z.string().optional(),
});

const featureItem = z.strictObject({
  feature_id: positiveId,
  feature_name: z.string(),
  quantity: nonNegativeInt.nullish(),
  feature_defn_state: z.number().int().optional(),
  status: z.string().optional(),
});

const layoutItem = z.strictObject({
  layout_id: positiveId,
  layout_name: z.string(),
  layout_capacity: nonNegativeInt,
  default_layout: z.enum(["T", "F"]),
  layout_defn_state: z.number().int().optional(),
  layout_description: z.string().optional(),
  layout_description_id: intOrEmpty.optional(),
  layout_diagram_glyph: z.string().optional(),
  layout_diagram_id: intOrEmpty.optional(),
  layout_diagram_name: z.string().optional(),
  layout_diagram_type: intOrEmpty.optional(),
  layout_instruction: z.union([z.number().int(), z.string()]).optional(),
  layout_instruction_id: intOrEmpty.optional(),
  layout_photo_glyph: z.string().optional(),
  layout_photo_id: intOrEmpty.optional(),
  layout_photo_name: z.string().optional(),
  layout_photo_type: intOrEmpty.optional(),
  layout_ratio: numberOrEmpty.optional(),
  // ISO 8601 durations such as "PT30M", or "" when unset.
  layout_setup_tm: z.string().optional(),
  layout_tdown_tm: z.string().optional(),
  crc: z.string().optional(),
  status: z.string().optional(),
});

const hoursItem = z.strictObject({
  day_id: z.number().int(),
  day_name: z.string(),
  open: z.string(),
  close: z.string(),
  effective_start_dt: z.string(),
  effective_end_dt: z.string(),
  crc: z.string().optional(),
  status: z.string().optional(),
});

const directSchedule = z.strictObject({
  direct_schedule_type_id: z.number().int(),
  direct_schedule_type_name: z.string(),
  direct_schedule_duration: z.number().int(),
  crc: z.string().optional(),
  status: z.string().optional(),
});

const room = z.strictObject({
  mapTarget: z.union([buildingTarget, coordinateTarget]),
  space_name: z.string().min(1),
  formal_name: z.string(),
  partition_id: intOrEmpty,
  partition_name: z.string(),
  max_capacity: nonNegativeInt,
  waitlist: z.string(),
  always_shared: z.enum(["T", "F"]),
  building_id: intOrEmpty.optional(),
  building_name: z.string().optional(),
  last_mod_dt: z.iso.datetime({ offset: true }).optional(),
  last_mod_user: z.string().optional(),
  fill_ratio: numberOrEmpty.optional(),
  crc: z.string().optional(),
  status: z.string().optional(),
  comment_id: intOrEmpty.optional(),
  comments: z.string().optional(),
  instruction_id: intOrEmpty.optional(),
  instructions: z.string().optional(),
  assign_buffer: z
    .strictObject({
      assign_buffer_perm: z.string(),
      assign_buffer_duration: z.string(),
    })
    .optional(),
  category: z.array(categoryItem),
  feature: z.array(featureItem),
  layout: z.array(layoutItem),
  hours: z.array(hoursItem).optional(),
  direct_schedule: directSchedule.optional(),
});

export const twentyFiveLiveSpaceSourceSchema = room
  .omit({ mapTarget: true, category: true, feature: true, layout: true, hours: true })
  .extend({
    space_id: positiveId,
    category: records(categoryItem.strip()),
    feature: records(featureItem.strip()),
    layout: records(layoutItem.strip()),
    hours: optionalRecords(hoursItem.strip()),
    direct_schedule: directSchedule.strip().optional(),
  })
  .strip();

export const twentyFiveLiveRoomsSchema = z
  .record(z.string().regex(/^[1-9]\d*$/), room)
  .refine((rooms) => Object.keys(rooms).length > 0);
