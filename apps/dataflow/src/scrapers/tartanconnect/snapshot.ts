import type { BrowserContext } from "playwright";
import {
  TARTANCONNECT_EVENTS_KEY,
  type TartanConnectEvent,
  tartanConnectEventsSchema,
} from "../../schemas/tartanconnect-events.ts";
import { createS3Client, type JsonStore, readS3Env, writeJsonVerified } from "../../utils/s3.ts";
import { postSlackFailure } from "../../utils/slack.ts";
import { type Credentials, withCmuBrowser } from "../cmu/browser.ts";
import { readTartanConnectEvents } from "./session.ts";

export const TARTANCONNECT_JOB = "@cmumaps/tartanconnect";

export async function publishTartanConnectEvents(events: TartanConnectEvent[], store: JsonStore) {
  const validated = tartanConnectEventsSchema.parse(events);
  await writeJsonVerified(store, TARTANCONNECT_EVENTS_KEY, validated, tartanConnectEventsSchema);
  return validated.length;
}

export async function runTartanConnect(
  context: BrowserContext,
  credentials: Credentials | undefined,
  store: JsonStore,
) {
  const events = await readTartanConnectEvents(context, credentials);
  const count = await publishTartanConnectEvents(events, store);
  console.log(`Published ${count} TartanConnect events.`);
  return count;
}

async function main() {
  const { PROFILE_DIR: profile, ANDREW_ID: username, ANDREW_PASSWORD: password } = Bun.env;
  if (!profile) throw new Error("The TartanConnect scraper requires PROFILE_DIR.");
  const credentials = username && password ? { username, password } : undefined;
  const s3 = createS3Client(readS3Env());
  await withCmuBrowser(profile, (context) => runTartanConnect(context, credentials, s3));
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "TartanConnect scraper failed.");
    await postSlackFailure(TARTANCONNECT_JOB, 1, error);
    process.exitCode = 1;
  }
}
