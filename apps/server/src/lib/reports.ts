import { z } from "zod";
import { HttpError } from "../middleware/errorHandler";

export const reportSchema = z.strictObject({
  message: z.string().trim().min(1).max(3000),
  path: z.string().min(1).max(2000),
  appVersion: z.string().min(1).max(100),
  platform: z.string().min(1).max(100),
});

export type Report = z.infer<typeof reportSchema>;

/** Per-process backstop, not a distributed abuse-prevention system. */
export class ReportLimiter {
  private entries = new Map<string, { count: number; expires: number }>();

  public check(address: string, now = Date.now()): void {
    for (const [key, entry] of this.entries) {
      if (entry.expires <= now) this.entries.delete(key);
    }
    const entry = this.entries.get(address);
    if (entry) {
      if (entry.count >= 5) throw new HttpError(429, "Too many reports. Please try again later.");
      entry.count++;
    } else {
      if (this.entries.size >= 10_000) {
        throw new HttpError(429, "Too many reports. Please try again later.");
      }
      this.entries.set(address, { count: 1, expires: now + 10 * 60_000 });
    }
  }
}

export const deliverReport = async (
  input: unknown,
  webhook: string | undefined,
  send: typeof fetch = fetch,
): Promise<void> => {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(422, "Invalid report.");
  if (!webhook) throw new HttpError(503, "Anonymous reporting is unavailable. Please use Email.");
  const report = parsed.data;
  const text = [
    report.message,
    "",
    "---",
    `Path: ${report.path}`,
    `App: ${report.appVersion}`,
    `Platform: ${report.platform}`,
  ].join("\n");
  try {
    const response = await send(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        mrkdwn: false,
        unfurl_links: false,
        unfurl_media: false,
        blocks: [
          { type: "section", text: { type: "plain_text", text: report.message } },
          {
            type: "section",
            text: {
              type: "plain_text",
              text: [
                `Path: ${report.path}`,
                `App: ${report.appVersion}`,
                `Platform: ${report.platform}`,
              ].join("\n"),
            },
          },
        ],
      }),
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (!response.ok || (await response.text()).trim() !== "ok") throw new Error("Rejected");
  } catch {
    // Never expose the webhook URL, message contents, or upstream response.
    throw new HttpError(502, "Could not deliver the report. Please try again or use Email.");
  }
};
