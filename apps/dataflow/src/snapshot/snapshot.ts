import { z } from "zod";
import { createS3Client, readS3Env } from "../utils/s3.ts";
import { postSlackFailure } from "../utils/slack.ts";
import { commitSnapshot } from "./github.ts";
import { readSnapshotFiles } from "./source.ts";

const dataRepoEnvSchema = z.object({
  GH_DATA_REPO: z.string().min(1).default("scottylabs-labrador/cmumaps-data"),
  GH_DATA_BRANCH: z.string().min(1).default("main"),
  GH_DATA_TOKEN: z.string().min(1),
});

try {
  const env = dataRepoEnvSchema.parse(process.env);
  const files = await readSnapshotFiles(createS3Client(readS3Env()).readBytes);
  const commit = await commitSnapshot(
    { repo: env.GH_DATA_REPO, branch: env.GH_DATA_BRANCH, token: env.GH_DATA_TOKEN },
    files,
  );

  if (commit === null) {
    console.log(`No changes: ${env.GH_DATA_REPO} already matches the bucket`);
  } else {
    console.log(`Committed ${commit.paths.join(", ")}: ${commit.url}`);
  }
} catch (error) {
  await postSlackFailure("@cmumaps/snapshot", 1, error);
  throw error;
}
