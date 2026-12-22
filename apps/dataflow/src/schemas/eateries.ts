import { z } from "zod";

export const EATERIES_KEY = "eateries.json";
export const EATERY_MENUS_KEY = "eatery-menus.json";
export const EATERY_TARGETS_KEY = "eatery-targets.json";

const conceptIdKey = z
  .string()
  .regex(/^[1-9]\d*$/)
  .refine((id) => Number.isSafeInteger(Number(id)), "Expected a safe integer concept ID");
const nonEmptyText = z.string().trim().min(1);
const httpUrl = z.url({ protocol: /^https?$/ });

const openingIntervalSchema = z
  .strictObject({ start: z.int(), end: z.int() })
  .refine(({ start, end }) => end > start, "Expected end after start");

const listingSchema = z.strictObject({
  conceptId: z.int().positive(),
  name: nonEmptyText,
  location: nonEmptyText,
  description: z.string().nullable(),
  imageUrl: httpUrl.nullable(),
  menuUrl: httpUrl.nullable(),
  schedule: z
    .record(z.iso.date(), z.array(openingIntervalSchema))
    .refine((schedule) => Object.keys(schedule).length > 0, "Expected at least one schedule date"),
});

export const eateriesSchema = z.strictObject({
  scrapedAt: z.iso.datetime(),
  listings: z
    .array(listingSchema)
    .min(1)
    .refine(
      (listings) => new Set(listings.map(({ conceptId }) => conceptId)).size === listings.length,
      "Expected distinct concept IDs",
    ),
});

export const eateryMenusSchema = z.record(conceptIdKey, httpUrl);

const eateryTargetSchema = z.union([
  z.strictObject({ buildingCode: nonEmptyText, floorLevel: nonEmptyText, room: nonEmptyText }),
  z.strictObject({
    outside: z.strictObject({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    }),
  }),
]);

export const eateryTargetsSchema = z
  .record(conceptIdKey, eateryTargetSchema)
  .refine((targets) => Object.keys(targets).length > 0, "Expected at least one eatery target");

export type EateryTarget = z.infer<typeof eateryTargetSchema>;
export type ScrapedEatery = z.infer<typeof listingSchema>;
export type EaterySnapshot = z.infer<typeof eateriesSchema>;
