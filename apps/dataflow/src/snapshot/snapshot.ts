import { z } from "zod";
import { readEnv } from "../deserializer/env.ts";
import { commitSnapshot } from "./github.ts";
import { readSnapshotFiles, s3Reader } from "./source.ts";

const dataRepoEnvSchema = z.object({
  GH_DATA_REPO: z.string().min(1).default("scottylabs-labrador/cmumaps-data"),
  GH_DATA_BRANCH: z.string().min(1).default("main"),
  GH_DATA_TOKEN: z.string().min(1),
});

const env = dataRepoEnvSchema.parse(process.env);
const files = await readSnapshotFiles(s3Reader(readEnv()));
const commit = await commitSnapshot(
  { repo: env.GH_DATA_REPO, branch: env.GH_DATA_BRANCH, token: env.GH_DATA_TOKEN },
  files,
);

if (commit === null) {
  console.log(`No changes: ${env.GH_DATA_REPO} already matches the bucket`);
} else {
  console.log(`Committed ${commit.paths.join(", ")}: ${commit.url}`);
}
