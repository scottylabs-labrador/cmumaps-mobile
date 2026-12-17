import { expect, test, vi } from "vite-plus/test";
import { type PopulateResult, runEateryJob } from "./populate.ts";

const result = (overrides: Partial<PopulateResult> = {}): PopulateResult => ({
  rows: [],
  omitted: [],
  exitCode: 0,
  ...overrides,
});

const quiet = { log: vi.fn(), warn: vi.fn() };

test("rebuilds the server caches only after the Eatery write commits", async () => {
  const commit = Promise.withResolvers<PopulateResult>();
  const refresh = vi.fn(async () => undefined);
  const job = runEateryJob(() => commit.promise, { refresh, ...quiet });
  await Promise.resolve();
  expect(refresh).not.toHaveBeenCalled();
  commit.resolve(result());
  await expect(job).resolves.toBe(0);
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("rebuilds the caches when valid rows committed but some were omitted", async () => {
  const refresh = vi.fn(async () => undefined);
  const warn = vi.fn();
  const exitCode = await runEateryJob(
    async () => result({ omitted: ["3 (Cafe): no map target"], exitCode: 1 }),
    { refresh, log: vi.fn(), warn },
  );
  expect(exitCode).toBe(1);
  expect(warn).toHaveBeenCalledWith("Omitted 3 (Cafe): no map target");
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("never rebuilds after a source failure or a dry run", async () => {
  const refresh = vi.fn(async () => undefined);
  await expect(
    runEateryJob(() => Promise.reject(new Error("CMU Dining returned HTTP 503")), {
      refresh,
      ...quiet,
    }),
  ).rejects.toThrow("HTTP 503");
  await runEateryJob(async () => result(), { dryRun: true, refresh, ...quiet });
  expect(refresh).not.toHaveBeenCalled();
});

test("reports a failed rebuild as committed but not refreshed", async () => {
  await expect(
    runEateryJob(async () => result(), {
      refresh: () => Promise.reject(new Error("Map cache rebuild returned HTTP 403")),
      ...quiet,
    }),
  ).rejects.toThrow(
    "Postgres committed, but server cache refresh failed: Map cache rebuild returned HTTP 403",
  );
});

test("local runs do not need a refresh", async () => {
  await expect(runEateryJob(async () => result(), quiet)).resolves.toBe(0);
});
