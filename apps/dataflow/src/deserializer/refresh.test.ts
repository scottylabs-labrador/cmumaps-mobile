import { expect, test, vi } from "vite-plus/test";
import { readRefreshConfig, refillThenRefresh, requestCacheRebuild } from "./refresh.ts";

const config = {
  SERVER_URL: "http://server.internal:80",
  AUTH_ISSUER: "https://issuer.example/realms/test",
  AUTH_CLIENT_ID: "test",
  AUTH_CLIENT_SECRET: "fake-secret",
};

test("local runs do not require or read refresh configuration", () => {
  expect(readRefreshConfig(false)).toBeUndefined();
});

test("never requests refresh if the refill rolls back", async () => {
  const refresh = vi.fn();
  await expect(
    refillThenRefresh(() => Promise.reject(new Error("rolled back")), refresh),
  ).rejects.toThrow("rolled back");
  expect(refresh).not.toHaveBeenCalled();
});

test("refreshes only after commit and reports an HTTP failure as partial success", async () => {
  const commit = Promise.withResolvers<void>();
  const fetchRequest = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: "test-token" }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  const refresh = refillThenRefresh(
    () => commit.promise,
    () => requestCacheRebuild(config, fetchRequest),
  );
  expect(fetchRequest).not.toHaveBeenCalled();
  commit.resolve();
  await expect(refresh).rejects.toThrow(
    "Postgres committed, but server cache refresh failed: Map cache rebuild returned HTTP 403",
  );
  expect(fetchRequest).toHaveBeenNthCalledWith(
    2,
    new URL("http://server.internal/admin/caches/rebuild"),
    expect.objectContaining({ method: "POST", headers: { Authorization: "Bearer test-token" } }),
  );
  expect(fetchRequest).toHaveBeenCalledTimes(2);
});

test("retries transient responses and requires confirmation from the endpoint", async () => {
  const fetchRequest = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: "test-token" }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ access_token: "test-token" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const delay = vi.fn();
  await expect(requestCacheRebuild(config, fetchRequest, delay)).resolves.toBeUndefined();
  expect(delay).toHaveBeenCalledExactlyOnceWith(500);
});

test("the Eatery target rebuilds only the Eatery cache and names it in failures", async () => {
  const fetchRequest = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: "test-token" }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(requestCacheRebuild(config, fetchRequest, vi.fn(), "eateries")).rejects.toThrow(
    "Eatery cache rebuild returned HTTP 403",
  );
  expect(fetchRequest).toHaveBeenNthCalledWith(
    2,
    new URL("http://server.internal/admin/caches/eateries/rebuild"),
    expect.objectContaining({ method: "POST" }),
  );
});
