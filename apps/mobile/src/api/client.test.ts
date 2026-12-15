import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  getCookie: vi.fn(),
  notifySession: vi.fn(),
  fetch: vi.fn(),
  useInfiniteQuery: vi.fn(),
}));
vi.mock("@/auth/client", () => ({ authClient: { getCookie: mocks.getCookie } }));
vi.mock("@/auth/sessionEvents", () => ({ notifySession: mocks.notifySession }));
vi.mock("@/env", () => ({ env: { serverUrl: "https://example.invalid" } }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: vi.fn(),
  useQueries: vi.fn(),
  useInfiniteQuery: mocks.useInfiniteQuery,
}));

import { httpCampusDataAdapter, useSearch } from "./client";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.getCookie.mockResolvedValue("session=private-cookie");
});

test("typed search requests the supplied offset and stops at a null next offset", async () => {
  const page = { items: [], nextOffset: 40 };
  const signal = new AbortController().signal;
  mocks.fetch.mockResolvedValue(new Response(JSON.stringify(page)));
  useSearch("Room & Hall");
  const options = mocks.useInfiniteQuery.mock.calls[0]![0];
  expect(options.queryKey).toEqual(["search", "Room & Hall"]);
  expect(options.initialPageParam).toBe(0);
  expect(await options.queryFn({ pageParam: 20, signal })).toEqual(page);
  expect(mocks.fetch).toHaveBeenCalledWith(
    "https://example.invalid/search/page?query=Room+%26+Hall&offset=20",
    { headers: { accept: "application/json", cookie: "session=private-cookie" }, signal },
  );
  expect(options.getNextPageParam(page)).toBe(40);
  expect(options.getNextPageParam({ items: [], nextOffset: null })).toBeUndefined();
});

test("typed search sends the same position on every offset page", async () => {
  mocks.fetch.mockImplementation(async () => new Response('{"items":[],"nextOffset":null}'));
  const position = { latitude: 40.44, longitude: -79.94 };
  useSearch("Hall", position);
  const options = mocks.useInfiniteQuery.mock.calls[0]![0];
  expect(options.queryKey).toEqual(["search", "Hall", position]);
  for (const pageParam of [0, 20]) {
    await options.queryFn({ pageParam });
    expect(mocks.fetch.mock.lastCall?.[0]).toBe(
      `https://example.invalid/search/page?query=Hall&offset=${pageParam}&lat=40.44&lon=-79.94`,
    );
  }
});

test("Printer browsing sends structured filters and starts a new query when they change", async () => {
  mocks.fetch.mockImplementation(async () => new Response('{"items":[],"nextOffset":null}'));
  useSearch("printer", null, []);
  useSearch("printer", null, ["duplex", "color"]);
  const [all, filtered] = mocks.useInfiniteQuery.mock.calls.map(([options]) => options);
  expect(all.queryKey).not.toEqual(filtered.queryKey);
  expect(filtered.initialPageParam).toBe(0);
  await all.queryFn({ pageParam: 0 });
  expect(mocks.fetch.mock.lastCall?.[0]).toContain("&scope=printer");
  expect(mocks.fetch.mock.lastCall?.[0]).not.toContain("capabilities");
  await filtered.queryFn({ pageParam: 0 });
  expect(mocks.fetch.mock.lastCall?.[0]).toContain("&scope=printer&capabilities=color%2Cduplex");
});

afterEach(() => vi.unstubAllGlobals());

describe("authenticated campus API adapter", () => {
  test("loads the current cookie for every request instead of retaining a prior user's cookie", async () => {
    mocks.fetch.mockImplementation(() => Promise.resolve(new Response("{}")));
    await httpCampusDataAdapter.getBuildings();
    mocks.getCookie.mockResolvedValue("session=next-user");
    await httpCampusDataAdapter.getBuildings();
    expect(mocks.fetch.mock.calls[0]![1].headers.cookie).toBe("session=private-cookie");
    expect(mocks.fetch.mock.calls[1]![1].headers.cookie).toBe("session=next-user");
  });

  test("omits a missing cookie instead of sending an empty credential", async () => {
    mocks.getCookie.mockResolvedValue("");
    mocks.fetch.mockResolvedValue(new Response("{}"));
    await httpCampusDataAdapter.getBuildings();
    expect(mocks.fetch).toHaveBeenCalledWith("https://example.invalid/buildings", {
      headers: { accept: "application/json" },
      signal: undefined,
    });
  });

  test.each([401, 403, 500])("HTTP %s emits an expiry hint only for 401", async (status) => {
    mocks.fetch.mockResolvedValue(new Response(null, { status }));
    await expect(httpCampusDataAdapter.getBuildings()).rejects.toThrow(`${status} /buildings`);
    expect(mocks.notifySession).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    if (status === 401) expect(mocks.notifySession).toHaveBeenCalledWith("unauthorized");
  });

  test("a network failure does not announce an expired session", async () => {
    mocks.fetch.mockRejectedValue(new Error("offline"));
    await expect(httpCampusDataAdapter.getBuildings()).rejects.toThrow("offline");
    expect(mocks.notifySession).not.toHaveBeenCalled();
  });
});
