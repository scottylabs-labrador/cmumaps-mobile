import {
  EATERY_TARGETS_KEY,
  eateryTargetsSchema,
  type EateryTarget,
} from "../../schemas/eateries.ts";

export { EATERY_TARGETS_KEY, type EateryTarget };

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
