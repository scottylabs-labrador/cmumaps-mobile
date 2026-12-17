import { expect, test, vi } from "vite-plus/test";
import { commitMessage, commitSnapshot, gitBlobSha } from "./github.ts";

const target = { repo: "owner/data", branch: "main", token: "secret" };
const bytes = (text: string) => new TextEncoder().encode(text);

const files = [
  { path: "buildings.json", bytes: bytes('{"a":1}') },
  { path: "placements.json", bytes: bytes('{"b":2}') },
];

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

/** A fake data repository whose root tree holds `existing` files. */
function fakeGitHub(existing: Record<string, Uint8Array>, patchStatus = 200) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = input.replace("https://api.github.com/repos/owner/data", "");
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    if (path === "/git/ref/heads/main") return json({ object: { sha: "head1" } });
    if (path === "/git/commits/head1") return json({ tree: { sha: "tree1" } });
    if (path === "/git/trees/tree1") {
      return json({
        truncated: false,
        tree: [
          ...Object.entries(existing).map(([name, content]) => ({
            path: name,
            type: "blob",
            sha: gitBlobSha(content),
          })),
          { path: "docs", type: "tree", sha: "ignored" },
        ],
      });
    }
    if (path === "/git/blobs") return json({ sha: `blob-${calls.length}` }, 201);
    if (path === "/git/trees") return json({ sha: "tree2" }, 201);
    if (path === "/git/commits") return json({ sha: "commit2" }, 201);
    if (path === "/git/refs/heads/main") {
      return patchStatus === 200
        ? json({ object: { sha: "commit2" } })
        : json({ message: "Update is not a fast forward" }, patchStatus);
    }
    return json({ message: "unexpected" }, 404);
  });
  return { fetchMock, calls };
}

const writes = <T extends { method: string }>(calls: T[]) =>
  calls.filter((call) => call.method !== "GET");

test("gitBlobSha matches git's hash for a known file", () => {
  // `printf 'hello\n' | git hash-object --stdin`
  expect(gitBlobSha(bytes("hello\n"))).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
});

test("writes nothing when every file already matches", async () => {
  const { fetchMock, calls } = fakeGitHub({
    "buildings.json": files[0]!.bytes,
    "placements.json": files[1]!.bytes,
  });
  const result = await commitSnapshot(target, files, { fetch: fetchMock });
  expect(result).toBeNull();
  expect(writes(calls)).toEqual([]);
});

test("one changed file makes one commit with one new blob", async () => {
  const { fetchMock, calls } = fakeGitHub({
    "buildings.json": files[0]!.bytes,
    "placements.json": bytes("old"),
  });
  const result = await commitSnapshot(target, files, {
    fetch: fetchMock,
    now: new Date("2026-12-16T08:00:00Z"),
  });

  expect(result).toEqual({
    sha: "commit2",
    url: "https://github.com/owner/data/commit/commit2",
    paths: ["placements.json"],
  });
  expect(writes(calls).map((call) => `${call.method} ${call.path}`)).toEqual([
    "POST /git/blobs",
    "POST /git/trees",
    "POST /git/commits",
    "PATCH /git/refs/heads/main",
  ]);
  const blob = calls.find((call) => call.path === "/git/blobs")?.body as { content: string };
  expect(Buffer.from(blob.content, "base64").toString()).toBe('{"b":2}');
  expect(calls.find((call) => call.path === "/git/commits")?.body).toEqual({
    message: "chore: sync floorplan data 2026-12-16\n\n- placements.json",
    tree: "tree2",
    parents: ["head1"],
  });
  expect(calls.find((call) => call.path === "/git/refs/heads/main")?.body).toEqual({
    sha: "commit2",
    force: false,
  });
});

test("several changed or new files still make one commit", async () => {
  const { fetchMock, calls } = fakeGitHub({ "buildings.json": bytes("old") });
  const result = await commitSnapshot(target, files, { fetch: fetchMock });

  expect(result?.paths).toEqual(["buildings.json", "placements.json"]);
  expect(calls.filter((call) => call.path === "/git/blobs")).toHaveLength(2);
  expect(calls.filter((call) => call.path === "/git/commits")).toHaveLength(1);
  const tree = calls.find((call) => call.path === "/git/trees" && call.method === "POST")?.body as {
    base_tree: string;
    tree: { path: string; mode: string }[];
  };
  expect(tree.base_tree).toBe("tree1");
  expect(tree.tree.map((entry) => entry.path)).toEqual(["buildings.json", "placements.json"]);
  expect(tree.tree.every((entry) => entry.mode === "100644")).toBe(true);
});

test("fails loudly when the branch moved and the ref update is rejected", async () => {
  const { fetchMock } = fakeGitHub({}, 422);
  await expect(commitSnapshot(target, files, { fetch: fetchMock })).rejects.toThrow(
    /PATCH \/git\/refs\/heads\/main failed with 422/,
  );
});

test("sends the token and rejects a failed read", async () => {
  const headers: unknown[] = [];
  const fetchMock = async (_input: string, init?: RequestInit) => {
    headers.push(init?.headers);
    return json({ message: "Bad credentials" }, 401);
  };
  await expect(commitSnapshot(target, files, { fetch: fetchMock })).rejects.toThrow(
    /failed with 401: .*Bad credentials/,
  );
  expect(headers[0]).toMatchObject({ Authorization: "Bearer secret" });
});

test("commit message lists every changed file", () => {
  expect(commitMessage(["a.json", "b.json"], new Date("2026-01-02T08:00:00Z"))).toBe(
    "chore: sync floorplan data 2026-01-02\n\n- a.json\n- b.json",
  );
});
