import { EATERIES_KEY, eateriesSchema } from "../../schemas/eateries.ts";
import { createS3Client, readS3Env } from "../../utils/s3.ts";
import { postSlackFailure } from "../../utils/slack.ts";
import { fetchEateries } from "./source.ts";

export async function publishEateries(
  write: (key: string, body: string) => Promise<unknown>,
  scrape = fetchEateries,
  now = new Date(),
) {
  const snapshot = eateriesSchema.parse({ scrapedAt: now.toISOString(), listings: await scrape() });
  await write(EATERIES_KEY, JSON.stringify(snapshot));
  return snapshot.listings.length;
}

if (import.meta.main) {
  try {
    const { writeJson } = createS3Client(readS3Env());
    const count = await publishEateries(writeJson);
    console.log(`Published ${count} dining listings to ${EATERIES_KEY}`);
  } catch (error) {
    await postSlackFailure("@cmumaps/eateries", 1, error);
    throw error;
  }
}
