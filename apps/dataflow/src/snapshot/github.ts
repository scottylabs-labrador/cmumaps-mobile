import { createHash } from "node:crypto";
import { z } from "zod";
import type { SnapshotFile } from "./source.ts";

const API = "https://api.github.com";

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

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const refSchema = z.object({ object: z.object({ sha: z.string() }) });
const commitSchema = z.object({ tree: z.object({ sha: z.string() }) });
const treeSchema = z.object({
  truncated: z.boolean().optional(),
  tree: z.array(z.object({ path: z.string(), type: z.string(), sha: z.string() })),
});
const shaSchema = z.object({ sha: z.string() });

/** The id git gives a file: the SHA-1 of `blob <size>\0` followed by the contents. */
export function gitBlobSha(bytes: Uint8Array): string {
  return createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

export function commitMessage(paths: readonly string[], date: Date): string {
  const day = date.toISOString().slice(0, 10);
  return `chore: sync floorplan data ${day}\n\n${paths.map((path) => `- ${path}`).join("\n")}`;
}

class GitHubClient {
  constructor(
    private readonly target: DataRepo,
    private readonly fetchImpl: FetchLike,
  ) {}

  async request<T>(method: string, path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    const response = await this.fetchImpl(`${API}/repos/${this.target.repo}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.target.token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`GitHub ${method} ${path} failed with ${response.status}: ${detail}`);
    }
    return schema.parse(await response.json());
  }
}

/**
 * Makes one commit on the data repository's branch containing every file whose contents differ
 * from the branch head. Returns `null` without writing anything when all files already match.
 * Only files at the repository root are compared. The ref is fast-forwarded without force, so a
 * concurrent push makes the job fail instead of being overwritten.
 */
export async function commitSnapshot(
  target: DataRepo,
  files: readonly SnapshotFile[],
  options: { now?: Date; fetch?: FetchLike } = {},
): Promise<SnapshotCommit | null> {
  const client = new GitHubClient(target, options.fetch ?? fetch);
  const ref = `heads/${target.branch}`;

  const head = (await client.request("GET", `/git/ref/${ref}`, refSchema)).object.sha;
  const { tree } = await client.request("GET", `/git/commits/${head}`, commitSchema);
  const current = await client.request("GET", `/git/trees/${tree.sha}`, treeSchema);
  if (current.truncated)
    throw new Error("GitHub returned a truncated tree for the data repository");
  const known = new Map(
    current.tree.filter((entry) => entry.type === "blob").map((entry) => [entry.path, entry.sha]),
  );

  const changed = files.filter((file) => known.get(file.path) !== gitBlobSha(file.bytes));
  if (changed.length === 0) return null;

  const entries: { path: string; mode: string; type: string; sha: string }[] = [];
  for (const file of changed) {
    const blob = await client.request("POST", "/git/blobs", shaSchema, {
      content: Buffer.from(file.bytes).toString("base64"),
      encoding: "base64",
    });
    entries.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
  }

  const paths = changed.map((file) => file.path);
  const newTree = await client.request("POST", "/git/trees", shaSchema, {
    base_tree: tree.sha,
    tree: entries,
  });
  const commit = await client.request("POST", "/git/commits", shaSchema, {
    message: commitMessage(paths, options.now ?? new Date()),
    tree: newTree.sha,
    parents: [head],
  });
  await client.request("PATCH", `/git/refs/${ref}`, refSchema, { sha: commit.sha, force: false });

  return { sha: commit.sha, url: `https://github.com/${target.repo}/commit/${commit.sha}`, paths };
}
