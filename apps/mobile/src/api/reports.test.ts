import { afterEach, expect, test, vi } from "vite-plus/test";
vi.mock("@/env", () => ({ env: { serverUrl: "https://example.test" } }));
import { submitAnonymousReport } from "./reports";

afterEach(() => vi.unstubAllGlobals());

test("sends only the report payload without credentials", async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  const report = { message: "problem", path: "/A?src=B", appVersion: "1", platform: "ios 27" };
  await submitAnonymousReport(report);
  expect(send).toHaveBeenCalledWith(
    "https://example.test/reports",
    expect.objectContaining({
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    }),
  );
});

test.each([429, 503, 502])("surfaces a helpful error for HTTP %s", async (status) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
  await expect(
    submitAnonymousReport({ message: "x", path: "/", appVersion: "1", platform: "ios" }),
  ).rejects.toThrow();
});
