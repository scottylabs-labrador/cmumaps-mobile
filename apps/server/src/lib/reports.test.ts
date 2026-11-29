import { expect, test, vi } from "vite-plus/test";
import { deliverReport, ReportLimiter } from "./reports";

const report = {
  message: "  Broken <!channel>  ",
  path: "/?src=A&dst=B",
  appVersion: "1.0",
  platform: "ios 27",
};

test("posts trimmed message and diagnostic context as plain text without markup", async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response("ok"));
  await deliverReport(report, "https://hooks.slack.com/services/test", send);
  const options = send.mock.calls[0]?.[1];
  if (typeof options?.body !== "string") throw new Error("Expected JSON string body");
  const payload = JSON.parse(options.body);
  expect(payload.text).toBe(
    "Broken <!channel>\n\n---\nPath: /?src=A&dst=B\nApp: 1.0\nPlatform: ios 27",
  );
  expect(payload.mrkdwn).toBe(false);
  expect(payload.blocks[0].text).toEqual({ type: "plain_text", text: "Broken <!channel>" });
  expect(options?.signal).toBeInstanceOf(AbortSignal);
  expect(options?.redirect).toBe("error");
});

test("rejects invalid reports without sending", async () => {
  const send = vi.fn<typeof fetch>();
  for (const input of [
    { ...report, message: " " },
    { ...report, message: "x".repeat(3001) },
    { ...report, path: "x".repeat(2001) },
    { ...report, identity: "secret" },
    { message: "hello" },
  ]) {
    await expect(deliverReport(input, "webhook", send)).rejects.toMatchObject({ status: 422 });
  }
  expect(send).not.toHaveBeenCalled();
});

test("missing configuration returns unavailable", async () => {
  await expect(deliverReport(report, undefined)).rejects.toMatchObject({ status: 503 });
});

test("upstream errors, non-ok responses, and timeouts are sanitized and never retried", async () => {
  for (const send of [
    vi.fn<typeof fetch>().mockResolvedValue(new Response("secret", { status: 500 })),
    vi.fn<typeof fetch>().mockResolvedValue(new Response("invalid_payload")),
    vi.fn<typeof fetch>().mockRejectedValue(new Error("webhook-secret")),
    vi.fn<typeof fetch>().mockRejectedValue(new DOMException("Timeout", "TimeoutError")),
  ]) {
    await expect(deliverReport(report, "webhook-secret", send)).rejects.toMatchObject({
      status: 502,
    });
    expect(send).toHaveBeenCalledTimes(1);
  }
});

test("rate limit isolates addresses and expires after ten minutes", () => {
  const limiter = new ReportLimiter();
  for (let i = 0; i < 5; i++) limiter.check("a", 0);
  expect(() => limiter.check("a", 1)).toThrow("Too many reports");
  expect(() => limiter.check("b", 1)).not.toThrow();
  expect(() => limiter.check("a", 600_000)).not.toThrow();
});
