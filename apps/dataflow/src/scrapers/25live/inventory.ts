import { z } from "zod";

const id = z.number().int().positive();
const capacity = z.number().int().nonnegative();
const category = z.object({ category_id: id, category_name: z.string() });
const feature = z.object({
  feature_id: id,
  feature_name: z.string(),
  quantity: z.number().int().nonnegative().nullish(),
});
const layout = z.object({
  layout_id: id,
  layout_name: z.string(),
  layout_capacity: capacity,
  default_layout: z.enum(["T", "F"]),
});

function records<T extends z.ZodType>(schema: T) {
  return z
    .union([z.array(schema), schema])
    .nullish()
    .transform((value) => {
      if (value == null) return [];
      return Array.isArray(value) ? value : [value];
    });
}

const location = z.object({
  space_id: id,
  space_name: z.string().min(1),
  formal_name: z.string(),
  building_name: z.string(),
  max_capacity: capacity,
  category: records(category),
  feature: records(feature),
  layout: records(layout),
});

const response = z.object({
  spaces: z.object({
    space: z.array(location).min(1),
    count: z.number().int().nonnegative().optional(),
  }),
});

export function parseInventory(input: unknown) {
  const result = response.safeParse(input);
  if (!result.success) throw new Error("25Live returned an invalid or empty location inventory.");
  const { space: entries, count } = result.data.spaces;
  if (count !== undefined && count !== entries.length) {
    throw new Error("25Live returned an incomplete location inventory.");
  }
  if (new Set(entries.map((entry) => entry.space_id)).size !== entries.length) {
    throw new Error("25Live returned duplicate location IDs.");
  }
  return { count: entries.length, entries: entries.toSorted((a, b) => a.space_id - b.space_id) };
}

export type Inventory = ReturnType<typeof parseInventory>;
