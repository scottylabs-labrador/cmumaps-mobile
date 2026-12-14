import { expect, test, vi } from "vite-plus/test";
import { createRefreshableSnapshot } from "./refreshableSnapshot.ts";

test("keeps the previous pair until a full rebuild succeeds and allows a retry", async () => {
  const old = { search: "old index", graph: "old graph" };
  const next = { search: "new index", graph: "new graph" };
  const candidate = Promise.withResolvers<typeof next>();
  const build = vi
    .fn()
    .mockResolvedValueOnce(old)
    .mockReturnValueOnce(candidate.promise)
    .mockResolvedValueOnce(next);
  const cache = createRefreshableSnapshot<typeof next>(build);
  await expect(cache.get()).resolves.toBe(old);
  const refresh = cache.refresh();
  await expect(cache.get()).resolves.toBe(old);
  candidate.reject(new Error("Graph build failed"));
  await expect(refresh).rejects.toThrow("Graph build failed");
  await expect(cache.get()).resolves.toBe(old);
  await expect(cache.refresh()).resolves.toBe(next);
  await expect(cache.get()).resolves.toBe(next);
});

test("coalesces cold reads and queues one new build for refreshes arriving during a build", async () => {
  const first = Promise.withResolvers<number>();
  const build = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(2);
  const cache = createRefreshableSnapshot<number>(build);
  const cold = cache.get();
  expect(cache.get()).toBe(cold);
  const refresh = cache.refresh();
  expect(cache.refresh()).toBe(refresh);
  first.resolve(1);
  await expect(cold).resolves.toBe(1);
  await expect(refresh).resolves.toBe(2);
  expect(build).toHaveBeenCalledTimes(2);
});
