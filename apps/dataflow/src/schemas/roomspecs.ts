import { z } from "zod";

export const ROOM_SPECS_KEY = "roomspecs.json";

const id = z.number().int().positive();
const capacity = z.number().int().nonnegative();

export const roomSpecSchema = z.object({
  space_id: id,
  space_name: z.string().min(1),
  formal_name: z.string(),
  building_name: z.string(),
  max_capacity: capacity,
  category: z.array(z.object({ category_id: id, category_name: z.string() })),
  feature: z.array(
    z.object({ feature_id: id, feature_name: z.string(), quantity: capacity.nullish() }),
  ),
  layout: z.array(
    z.object({
      layout_id: id,
      layout_name: z.string(),
      layout_capacity: capacity,
      default_layout: z.enum(["T", "F"]),
    }),
  ),
});

export const roomSpecsSchema = z
  .object({ count: z.number().int().positive(), entries: z.array(roomSpecSchema).min(1) })
  .refine(({ count, entries }) => count === entries.length, "Incomplete location inventory")
  .refine(
    ({ entries }) => new Set(entries.map((entry) => entry.space_id)).size === entries.length,
    "Duplicate location IDs",
  );

export type Inventory = z.infer<typeof roomSpecsSchema>;
