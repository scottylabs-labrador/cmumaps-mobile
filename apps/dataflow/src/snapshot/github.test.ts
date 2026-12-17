import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { commitMessage, commitSnapshot } from "./github.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const files = [
  { path: "buildings.json", bytes: bytes('{"a":1}') },
  { path: "placements.json", bytes: bytes('{"b":2}') },
];

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();

let root: string;
let remote: string;
const target = () => ({ repo: "owner/data", branch: "main", token: "secret-token" });

/** A bare repository standing in for GitHub, seeded with `existing` on `main`. */
async function seed(existing: Record<string, string>) {
  const work = join(root, "work");
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", remote);
  git(root, "init", "--quiet", "--initial-branch=main", work);
  for (const [name, content] of Object.entries(existing))
    await writeFile(join(work, name), content);
  await writeFile(join(work, "README.md"), "# data\n");
  git(work, "add", "-A");
  git(work, "commit", "--quiet", "-m", "seed");
  git(work, "push", "--quiet", remote, "HEAD:refs/heads/main");
}

const head = () => git(remote, "rev-parse", "main");
const commits = () => Number(git(remote, "rev-list", "--count", "main"));
const show = (path: string) => git(remote, "show", `main:${path}`);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "snapshot-test-"));
  remote = join(root, "remote.git");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test("pushes nothing when every file already matches", async () => {
  await seed({ "buildings.json": '{"a":1}', "placements.json": '{"b":2}' });
  const before = head();

  const result = await commitSnapshot(target(), files, { remoteUrl: remote });

  expect(result).toBeNull();
  expect(head()).toBe(before);
});

test("one changed file makes one commit that touches only that file", async () => {
  await seed({ "buildings.json": '{"a":1}', "placements.json": "old" });

  const result = await commitSnapshot(target(), files, {
    remoteUrl: remote,
    now: new Date("2026-12-16T08:00:00Z"),
  });

  expect(result?.paths).toEqual(["placements.json"]);
  expect(result?.sha).toBe(head());
  expect(result?.url).toBe(`https://github.com/owner/data/commit/${result?.sha}`);
  expect(commits()).toBe(2);
  expect(show("placements.json")).toBe('{"b":2}');
  expect(show("README.md")).toBe("# data");
  expect(git(remote, "log", "-1", "--format=%B", "main")).toBe(
    "chore: sync floorplan data 2026-12-16\n\n- placements.json",
  );
});

test("several changed or new files still make one commit", async () => {
  await seed({ "buildings.json": "old" });

  const result = await commitSnapshot(target(), files, { remoteUrl: remote });

  expect(result?.paths).toEqual(["buildings.json", "placements.json"]);
  expect(commits()).toBe(2);
  expect(show("buildings.json")).toBe('{"a":1}');
  expect(show("placements.json")).toBe('{"b":2}');
});

test("keeps the bytes exactly as published", async () => {
  await seed({});
  const crlf = bytes('{\r\n  "a": 1\r\n}\r\n');

  await commitSnapshot(target(), [{ path: "buildings.json", bytes: crlf }], { remoteUrl: remote });

  const saved = join(root, "check");
  git(root, "clone", "--quiet", remote, saved);
  expect(new Uint8Array(await readFile(join(saved, "buildings.json")))).toEqual(crlf);
});

test("fails without leaking the token when the branch is missing", async () => {
  await seed({});
  const error = await commitSnapshot({ ...target(), branch: "nope" }, files, {
    remoteUrl: remote,
  }).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(Error);
  expect(String(error)).toMatch(/git .*clone.* failed/);
  expect(String(error)).not.toContain("secret-token");
});

test("commit message lists every changed file", () => {
  expect(commitMessage(["a.json", "b.json"], new Date("2026-01-02T08:00:00Z"))).toBe(
    "chore: sync floorplan data 2026-01-02\n\n- a.json\n- b.json",
  );
});
