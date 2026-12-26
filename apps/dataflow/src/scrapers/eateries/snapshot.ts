import { EATERIES_KEY, eateriesSchema } from "../../schemas/eateries.ts";
import { createS3Client, type JsonStore, readS3Env, writeJsonVerified } from "../../utils/s3.ts";
import { postSlackFailure } from "../../utils/slack.ts";
import { fetchEateries } from "./source.ts";

export async function publishEateries(store: JsonStore, scrape = fetchEateries, now = new Date()) {
  const snapshot = eateriesSchema.parse({ scrapedAt: now.toISOString(), listings: await scrape() });
  await writeJsonVerified(store, EATERIES_KEY, snapshot, eateriesSchema);
  return snapshot.listings.length;
}

if (import.meta.main) {
  try {
    const count = await publishEateries(createS3Client(readS3Env()));
    console.log(`Published ${count} dining listings to ${EATERIES_KEY}`);
  } catch (error) {
    await postSlackFailure("@cmumaps/eateries", 1, error);
    throw error;
  }
}
