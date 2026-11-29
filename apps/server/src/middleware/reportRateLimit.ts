import { type AugmentedRequest, rateLimit } from "express-rate-limit";
import { HttpError } from "./errorHandler";

const windowMs = 10 * 60_000;

export const reportRateLimit = rateLimit({
  windowMs,
  limit: 10,
  // Keep the direct peer as the key; do not trust forwarded headers.
  keyGenerator: (req) => req.socket.remoteAddress ?? "unknown",
  legacyHeaders: false,
  standardHeaders: false,
  handler: (req, res, next) => {
    // The library sets rateLimit before invoking its rejection handler.
    const now = Date.now();
    const resetTime = (req as AugmentedRequest).rateLimit?.resetTime?.getTime() ?? now + windowMs;
    res.set("Retry-After", String(Math.max(0, Math.ceil((resetTime - now) / 1000))));
    next(new HttpError(429, "Too many reports. Please try again later."));
  },
});
