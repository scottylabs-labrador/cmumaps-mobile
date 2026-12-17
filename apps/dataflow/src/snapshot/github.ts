import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { SnapshotFile } from "./source.ts";

const run = promisify(execFile);

export interface DataRepo {
  /** `owner/name` of the repository that stores the snapshot. */
  repo: string;
  branch: string;
  token: string;
}

export interface SnapshotCommit {
  sha: string;
  url: string;
  paths: string[];
}

export function commitMessage(paths: readonly string[], date: Date): string {
  const day = date.toISOString().slice(0, 10);
  return `chore: sync floorplan data ${day}\n\n${paths.map((path) => `- ${path}`).join("\n")}`;
}

/**
 * Git reads the token from the environment, so it never appears in a command line, a remote
 * URL, or an error message.
 */
function gitEnv(token: string): NodeJS.ProcessEnv {
  const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.extraheader",
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${credentials}`,
  };
}

async function git(cwd: string, env: NodeJS.ProcessEnv, args: string[]): Promise<string> {
  try {
    const { stdout } = await run("git", args, { cwd, env, maxBuffer: 16 * 1024 * 1024 });
    return stdout.trim();
  } catch (error) {
    const stderr = error instanceof Error && "stderr" in error ? String(error.stderr).trim() : "";
    throw new Error(`git ${args.join(" ")} failed: ${stderr}`, { cause: error });
  }
}

/**
 * Makes one commit on the data repository's branch containing every file whose contents differ
 * from the branch head, and pushes it. Returns `null` without pushing when all files already
 * match. Only files at the repository root are compared. The push is not forced, so a concurrent
 * push makes the job fail instead of being overwritten.
 *
 * This uses the git binary rather than the GitHub blob API, which rejects the roughly 56 MB map
 * exports as too large.
 */
export async function commitSnapshot(
  target: DataRepo,
  files: readonly SnapshotFile[],
  options: { now?: Date; remoteUrl?: string } = {},
): Promise<SnapshotCommit | null> {
  const remoteUrl = options.remoteUrl ?? `https://github.com/${target.repo}.git`;
  const env = gitEnv(target.token);
  const dir = await mkdtemp(join(tmpdir(), "data-snapshot-"));
  try {
    await git(dir, env, [
      "-c",
      "core.autocrlf=false",
      "clone",
      "--quiet",
      "--depth=1",
      "--single-branch",
      `--branch=${target.branch}`,
      remoteUrl,
      ".",
    ]);

    for (const file of files) await writeFile(join(dir, file.path), file.bytes);
    await git(dir, env, ["add", "--", ...files.map((file) => file.path)]);
    const staged = await git(dir, env, ["diff", "--cached", "--name-only"]);
    const paths = staged === "" ? [] : staged.split("\n");
    if (paths.length === 0) return null;

    await git(dir, env, [
      "-c",
      "user.name=cmumaps-snapshot",
      "-c",
      "user.email=cmumaps-snapshot@users.noreply.github.com",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "--quiet",
      "-m",
      commitMessage(paths, options.now ?? new Date()),
    ]);
    await git(dir, env, ["push", "--quiet", "origin", `HEAD:refs/heads/${target.branch}`]);

    const sha = await git(dir, env, ["rev-parse", "HEAD"]);
    return { sha, url: `https://github.com/${target.repo}/commit/${sha}`, paths };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
