import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { runScraperSteps } from "./snapshot.ts";

test("runs steps in order and returns true when all succeed", async () => {
  const order: string[] = [];
  const reportFailure = vi.fn(async () => {});

  const ok = await runScraperSteps(
    [
      {
        job: "@cmumaps/25live",
        run: async () => {
          order.push("25live");
        },
      },
      {
        job: "@cmumaps/tartanconnect",
        run: async () => {
          order.push("tartanconnect");
        },
      },
    ],
    reportFailure,
  );

  expect(ok).toBe(true);
  expect(order).toEqual(["25live", "tartanconnect"]);
  expect(reportFailure).not.toHaveBeenCalled();
});

test("isolates a TartanConnect failure after 25Live succeeds", async () => {
  const failure = new Error("TartanConnect sign-in did not complete.");
  const reportFailure = vi.fn(async () => {});
  const run25Live = vi.fn(async () => {});

  const ok = await runScraperSteps(
    [
      { job: "@cmumaps/25live", run: run25Live },
      {
        job: "@cmumaps/tartanconnect",
        run: async () => {
          throw failure;
        },
      },
    ],
    reportFailure,
  );

  expect(ok).toBe(false);
  expect(run25Live).toHaveBeenCalledOnce();
  expect(reportFailure).toHaveBeenCalledExactlyOnceWith("@cmumaps/tartanconnect", failure);
});

test("still attempts later steps when an earlier step fails", async () => {
  const failure = new Error("25Live spaces request failed.");
  const reportFailure = vi.fn(async () => {});
  const runTartanConnect = vi.fn(async () => {});

  const ok = await runScraperSteps(
    [
      {
        job: "@cmumaps/25live",
        run: async () => {
          throw failure;
        },
      },
      { job: "@cmumaps/tartanconnect", run: runTartanConnect },
    ],
    reportFailure,
  );

  expect(ok).toBe(false);
  expect(runTartanConnect).toHaveBeenCalledOnce();
  expect(reportFailure).toHaveBeenCalledExactlyOnceWith("@cmumaps/25live", failure);
});
