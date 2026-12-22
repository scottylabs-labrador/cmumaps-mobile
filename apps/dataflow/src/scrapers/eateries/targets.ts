import {
  EATERY_TARGETS_KEY,
  eateryTargetsSchema,
  type EateryTarget,
} from "../../schemas/eateries.ts";

export { EATERY_TARGETS_KEY, type EateryTarget };
// CMU Dining publishes no menu links right now. These stand in until it does, and a link on the
// concept page takes precedence. Temporary: 113 exists so the menu button can be tested in the app.
export const eateryMenuUrls: ReadonlyMap<number, string> = new Map([
  [113, "https://www.aubonpain.com/Assets/Au-Bon-Pain-Menufull.Pdf"], // AU BON PAIN at SKIBO CAFE
]);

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
