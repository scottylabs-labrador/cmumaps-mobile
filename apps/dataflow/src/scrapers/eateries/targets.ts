import { z } from "zod";

export const EATERY_TARGETS_KEY = "eatery-targets.json";
// CMU Dining publishes no menu links right now. These stand in until it does, and a link on the
// concept page takes precedence. Temporary: 113 exists so the menu button can be tested in the app.
export const eateryMenuUrls: ReadonlyMap<number, string> = new Map([
  [113, "https://www.aubonpain.com/Assets/Au-Bon-Pain-Menufull.Pdf"], // AU BON PAIN at SKIBO CAFE
]);

const roomKey = z.string().trim().min(1);
const eateryTargetSchema = z.union([
  z.strictObject({ buildingCode: roomKey, floorLevel: roomKey, room: roomKey }),
  z.strictObject({
    outside: z.strictObject({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    }),
  }),
]);
const conceptIdKey = z
  .string()
  .regex(/^[1-9]\d*$/)
  .refine((id) => Number.isSafeInteger(Number(id)), "Expected a safe integer concept ID");
const eateryTargetsSchema = z
  .record(conceptIdKey, eateryTargetSchema)
  .refine((targets) => Object.keys(targets).length > 0, "Expected at least one eatery target");

export type EateryTarget = z.infer<typeof eateryTargetSchema>;

export async function loadEateryTargets(
  readJson: (key: string) => Promise<unknown>,
): Promise<ReadonlyMap<number, EateryTarget>> {
  try {
    const targets = eateryTargetsSchema.parse(await readJson(EATERY_TARGETS_KEY));
    return new Map(Object.entries(targets).map(([id, target]) => [Number(id), target]));
  } catch (error) {
    throw new Error(`Could not load ${EATERY_TARGETS_KEY}: ${String(error)}`, { cause: error });
  }
}
