import { expect, test, vi } from "vite-plus/test";
import {
  readRefreshConfig,
  refillThenRefresh,
  requestCacheRebuild,
  requestMapAndEateryCacheRebuild,
} from "./refresh.ts";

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

test("a failed Map refresh waits for the independent Eatery rebuild", async () => {
  const eateryRequested = Promise.withResolvers<void>();
  const eateryResponse = Promise.withResolvers<Response>();
  const fetchRequest = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/token")) return Response.json({ access_token: "test-token" });
    if (url.pathname === "/admin/caches/rebuild") return new Response(null, { status: 403 });
    expect(url.pathname).toBe("/admin/caches/eateries/rebuild");
    eateryRequested.resolve();
    return eateryResponse.promise;
  });
  const settled = vi.fn();
  const refresh = requestMapAndEateryCacheRebuild(config, fetchRequest).finally(settled);
  const failure = expect(refresh).rejects.toMatchObject({
    message: "POST /admin/caches/rebuild: Map cache rebuild returned HTTP 403",
    errors: [expect.any(Error)],
  });
  await eateryRequested.promise;
  expect(settled).not.toHaveBeenCalled();
  eateryResponse.resolve(new Response(null, { status: 204 }));
  await failure;
});

test("post-commit failures report both cache endpoints and preserve the aggregate", async () => {
  const fetchRequest = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/token")) return Response.json({ access_token: "test-token" });
    return new Response(null, { status: url.pathname.includes("eateries") ? 404 : 403 });
  });
  const map = "POST /admin/caches/rebuild: Map cache rebuild returned HTTP 403";
  const eatery = "POST /admin/caches/eateries/rebuild: Eatery cache rebuild returned HTTP 404";
  await expect(
    refillThenRefresh(
      async () => {},
      () => requestMapAndEateryCacheRebuild(config, fetchRequest),
    ),
  ).rejects.toMatchObject({
    message: `Postgres committed, but server cache refresh failed: ${map}; ${eatery}`,
    cause: expect.objectContaining({
      errors: [
        expect.objectContaining({ message: map }),
        expect.objectContaining({ message: eatery }),
      ],
    }),
  });
});
