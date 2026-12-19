import { z } from "zod";
import { type Inventory, roomSpecSchema } from "../../schemas/roomspecs.ts";

function records<T extends z.ZodType>(schema: T) {
  return z
    .union([z.array(schema), schema])
    .nullish()
    .transform((value) => {
      if (value == null) return [];
      return Array.isArray(value) ? value : [value];
    });
}

const location = roomSpecSchema.extend({
  category: records(roomSpecSchema.shape.category.unwrap()),
  feature: records(roomSpecSchema.shape.feature.unwrap()),
  layout: records(roomSpecSchema.shape.layout.unwrap()),
});

const response = z.object({
  spaces: z.object({
    space: z.array(location).min(1),
    count: z.number().int().nonnegative().optional(),
  }),
});

export function parseInventory(input: unknown): Inventory {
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
