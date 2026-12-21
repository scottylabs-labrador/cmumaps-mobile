import { createS3Client, readS3Env } from "../../utils/s3.ts";
import { postSlackFailure, postSlackWarning } from "../../utils/slack.ts";
import { with25LiveSession } from "./browser.ts";
import { refresh25Live } from "./refresh.ts";

const job = "@cmumaps/25live-reservations";

async function main() {
  const { PROFILE_DIR: profile, ANDREW_ID: username, ANDREW_PASSWORD: password } = Bun.env;
  if (!profile) throw new Error("The 25Live reservations scraper requires PROFILE_DIR.");
  const credentials = username && password ? { username, password } : undefined;
  const { readJson, writeJson } = createS3Client(readS3Env());
  const { roomCount, reservationCount } = await refresh25Live(
    {
      withSession: (read) => with25LiveSession({ profile, credentials }, read),
      readJson,
      writeJson,
      warnUnmapped: async (ids) => {
        const shown = ids.slice(0, 50).join(", ");
        const suffix = ids.length > 50 ? ` (+${ids.length - 50} more)` : "";
        const warning = `${ids.length} 25Live locations have no map target. Add mappings for space IDs: ${shown}${suffix}.`;
        console.warn(warning);
        await postSlackWarning(job, warning);
      },
    },
    new Date(),
  );
  console.log(
    `Published ${roomCount} mapped 25Live locations and ${reservationCount} reservations.`,
  );
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "25Live reservations scraper failed.");
  await postSlackFailure(job, 1, error);
  process.exitCode = 1;
}
