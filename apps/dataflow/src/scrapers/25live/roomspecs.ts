import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { postSlackFailure } from "../../utils/slack.ts";
import { runBrowser } from "./browser.ts";
import { filename, writeLocal } from "./output.ts";
import { publishS3 } from "./s3.ts";

const repoRoot = resolve(import.meta.dir, "../../../../..");

async function main() {
  const { values } = parseArgs({
    options: {
      output: {
        type: "string",
        default: join(repoRoot, "data", filename),
      },
      s3: { type: "boolean" },
    },
  });
  const configuredProfile = Bun.env["PROFILE_DIR"];
  if (values.s3 && !configuredProfile) {
    throw new Error("S3 mode requires PROFILE_DIR.");
  }
  const profile = configuredProfile || join(repoRoot, ".cmumaps", "25live-profile");
  const username = Bun.env["ANDREW_ID"];
  const password = Bun.env["ANDREW_PASSWORD"];
  const inventory = await runBrowser({
    profile,
    credentials: username && password ? { username, password } : undefined,
  });
  if (values.s3) {
    await publishS3(Bun.env, inventory);
    console.log(`Published ${inventory.count} 25Live locations to S3.`);
    return;
  }
  try {
    await writeLocal(values.output, inventory);
  } catch {
    throw new Error("Could not write the local 25Live snapshot.");
  }
  console.log(`Wrote ${inventory.count} 25Live locations.`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "25Live scraper failed.");
  await postSlackFailure("@cmumaps/25live-roomspecs", 1, error);
  process.exitCode = 1;
}
