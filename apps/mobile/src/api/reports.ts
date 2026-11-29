import { env } from "@/env";

export interface ReportPayload {
  message: string;
  path: string;
  appVersion: string;
  platform: string;
}

export const submitAnonymousReport = async (report: ReportPayload): Promise<void> => {
  const response = await fetch(`${env.serverUrl}/reports`, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(report),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error("Too many reports. Please try again later.");
    if (response.status === 503) {
      throw new Error("Anonymous reporting is unavailable. Please use Email.");
    }
    throw new Error("Could not send your report. Please try again or use Email.");
  }
};
