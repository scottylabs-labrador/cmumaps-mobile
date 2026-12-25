import { postSlackFailure } from "../../utils/slack.ts";
import { run25Live, TWENTY_FIVE_LIVE_JOB } from "../25live/snapshot.ts";
import { withCmuBrowser } from "../cmu/browser.ts";
import { runTartanConnect, TARTANCONNECT_JOB } from "../tartanconnect/snapshot.ts";

export interface ScraperStep {
  job: string;
  run: () => Promise<unknown>;
}

/**
 * Runs each scraper step in order inside the shared browser session.
 * A failure in one step reports its own Slack alert without blocking the others.
 */
export async function runScraperSteps(
  steps: readonly ScraperStep[],
  reportFailure: (job: string, error: unknown) => Promise<void> = (job, error) =>
    postSlackFailure(job, 1, error),
): Promise<boolean> {
  let failed = false;
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      failed = true;
      console.error(error instanceof Error ? error.message : `${step.job} failed.`);
      await reportFailure(step.job, error);
    }
  }
  return !failed;
}

async function main() {
  const { PROFILE_DIR: profile, ANDREW_ID: username, ANDREW_PASSWORD: password } = Bun.env;
  if (!profile) throw new Error("The personal scraper requires PROFILE_DIR.");
  const credentials = username && password ? { username, password } : undefined;
  const { createS3Client, readS3Env } = await import("../../utils/s3.ts");
  const s3 = createS3Client(readS3Env());

  const ok = await withCmuBrowser(profile, (context) =>
    runScraperSteps([
      { job: TWENTY_FIVE_LIVE_JOB, run: () => run25Live(context, credentials, s3) },
      { job: TARTANCONNECT_JOB, run: () => runTartanConnect(context, credentials, s3) },
    ]),
  );
  if (!ok) process.exitCode = 1;
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Personal scraper failed.");
    await postSlackFailure(TWENTY_FIVE_LIVE_JOB, 1, error);
    process.exitCode = 1;
  }
}
