import { afterEach, expect, test, vi } from "vite-plus/test";
import { postSlackFailure } from "./slack";

const url = "https://hooks.slack.com/services/test/webhook/secret";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("posts job metadata and the error message without credentials", async () => {
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", "test-env");
  vi.stubEnv("RAILWAY_PROJECT_ID", "test-project");
  vi.stubEnv("RAILWAY_SERVICE_ID", "test-service");
  vi.stubEnv("RAILWAY_DEPLOYMENT_ID", "test-deployment");
  vi.stubEnv("SLACK_DATAFLOW_WEBHOOK_URL", url);
  vi.stubEnv("GH_DATA_TOKEN", "test-secret-token");
  const post = vi.fn().mockResolvedValue(new Response("ok"));
  vi.stubGlobal("fetch", post);

  await postSlackFailure(
    "@cmumaps/snapshot",
    1,
    new Error(`Push rejected for test-secret-token at ${url}`),
  );

  expect(post).toHaveBeenCalledExactlyOnceWith(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: "@cmumaps/snapshot exited with status 1. <https://railway.com/project/test-project/service/test-service?id=test-deployment&amp;environmentId=test-env|Railway deployment>\nError: Push rejected for [redacted] at [redacted URL]",
      mrkdwn: true,
    }),
    redirect: "error",
    signal: expect.any(AbortSignal),
  });
});

test("falls back to the raw deployment ID when project or service IDs are missing", async () => {
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", "test-env");
  vi.stubEnv("RAILWAY_PROJECT_ID", undefined);
  vi.stubEnv("RAILWAY_SERVICE_ID", "test-service");
  vi.stubEnv("RAILWAY_DEPLOYMENT_ID", "test-deployment");
  vi.stubEnv("SLACK_DATAFLOW_WEBHOOK_URL", url);
  const post = vi.fn().mockResolvedValue(new Response("ok"));
  vi.stubGlobal("fetch", post);

  await postSlackFailure("@cmumaps/printers", 1, "Printer page unavailable");

  expect(post).toHaveBeenCalledExactlyOnceWith(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: "@cmumaps/printers exited with status 1. Railway deployment: test-deployment\nError: Printer page unavailable",
      mrkdwn: true,
    }),
    redirect: "error",
    signal: expect.any(AbortSignal),
  });
});

test("does not post from local runs or with missing or invalid configuration", async () => {
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", undefined);
  vi.stubEnv("SLACK_DATAFLOW_WEBHOOK_URL", url);
  const post = vi.fn();
  vi.stubGlobal("fetch", post);
  vi.spyOn(console, "error").mockImplementation(() => {});

  await postSlackFailure("snapshot", 1, "Missing file");
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", "test-env");
  vi.stubEnv("SLACK_DATAFLOW_WEBHOOK_URL", undefined);
  await postSlackFailure("snapshot", 1, "Missing file");
  vi.stubEnv("SLACK_DATAFLOW_WEBHOOK_URL", "https://example.com");
  await postSlackFailure("snapshot", 1, "Missing file");

  expect(post).not.toHaveBeenCalled();
});

test("delivery failures are best effort and do not log the webhook URL", async () => {
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", "test-env");
  vi.stubEnv("SLACK_DATAFLOW_WEBHOOK_URL", url);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const post = vi
    .fn()
    .mockResolvedValueOnce(new Response("rejected", { status: 429 }))
    .mockRejectedValueOnce(new Error(`Request failed: ${url}`));
  vi.stubGlobal("fetch", post);

  await postSlackFailure("printers", 1, "Printer page unavailable");
  await postSlackFailure("printers", 1, "Printer page unavailable");

  expect(log.mock.calls).toEqual([
    ["Dataflow Slack alert failed: HTTP 429."],
    ["Dataflow Slack alert delivery failed."],
  ]);
});
