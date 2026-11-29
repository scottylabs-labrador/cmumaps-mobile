import { once } from "node:events";
import express from "express";
import { expect, test, vi } from "vite-plus/test";
import { errorHandler } from "./errorHandler";
import { reportRateLimit } from "./reportRateLimit";

test("limits by socket address, counts downstream failures, and resets after ten minutes", async () => {
  const app = express();
  app.use(express.json());
  app.post(
    "/reports",
    (req, _res, next) => {
      // Simulate distinct socket peers without requiring extra loopback addresses.
      Object.defineProperty(req.socket, "remoteAddress", {
        configurable: true,
        value: req.get("Test-Socket-Address"),
      });
      next();
    },
    reportRateLimit,
    (req, res) => {
      res.sendStatus(req.body?.message ? 204 : 422);
    },
  );
  app.get("/reports", (_req, res) => {
    res.sendStatus(200);
  });
  app.use(errorHandler);

  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP address");
    const url = `http://127.0.0.1:${address.port}/reports`;
    const post = (peer: string, body = '{"message":"test"}') =>
      fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Test-Socket-Address": peer,
          "X-Forwarded-For": "203.0.113.9",
        },
        body,
      });

    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    const peer = "192.0.2.1";

    const malformed = await post(peer, "{");
    expect(malformed.status).toBe(500); // The existing app error handler handles parser errors.
    await malformed.text();
    const invalid = await post(peer, "{}");
    expect(invalid.status).toBe(422);
    await invalid.text();
    for (let i = 0; i < 9; i++) {
      const accepted = await post(peer);
      expect(accepted.status).toBe(204);
      expect(accepted.headers.has("Retry-After")).toBe(false);
      expect(accepted.headers.has("X-RateLimit-Limit")).toBe(false);
    }

    vi.setSystemTime(123_001);
    const blocked = await post(peer);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("477");
    expect(blocked.headers.has("RateLimit")).toBe(false);
    expect(blocked.headers.has("X-RateLimit-Limit")).toBe(false);
    await expect(blocked.json()).resolves.toEqual({
      status: 429,
      error: "Error",
      message: "Too many reports. Please try again later.",
    });

    expect((await post("192.0.2.2")).status).toBe(204);
    const get = await fetch(url);
    expect(get.status).toBe(200);
    await get.text();

    vi.setSystemTime(600_000);
    expect((await post(peer)).status).toBe(204);
  } finally {
    vi.useRealTimers();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
