import { load } from "cheerio";
import { z } from "zod";
import {
  type TartanConnectEvent,
  tartanConnectEventsSchema,
} from "../../schemas/tartanconnect-events.ts";

export const EVENTS_LIMIT = 5000;

export function eventsListUrl(limit = EVENTS_LIMIT) {
  const url = new URL("https://tartanconnect.cmu.edu/mobile_ws/v17/mobile_events_list");
  url.search = new URLSearchParams({
    range: "0",
    limit: String(limit),
    filter4_contains: "OR",
    filter4_notcontains: "OR",
    order: "undefined",
    search_word: "",
  }).toString();
  return url.href;
}

/** Joins the text of each block, for example "Sat, Dec 26, 2026 5 PM – 6 PM". */
export function htmlText(html: string) {
  const $ = load(html, null, false);
  const blocks = $("p").toArray();
  const parts = blocks.length ? blocks.map((block) => $(block).text()) : [$.root().text()];
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

const rowSchema = z
  .object({ fields: z.string(), listingSeparator: z.string().nullable() })
  .catchall(z.unknown());

/** Maps each row's positional `p0..pN` values to the names listed in its `fields` CSV. */
export function parseEventRows(response: unknown, limit = EVENTS_LIMIT): TartanConnectEvent[] {
  const rows = z.array(rowSchema).safeParse(response);
  if (!rows.success) throw new Error("TartanConnect returned an unrecognized event list.");
  // Separator rows count toward the limit, so a full page may hide more events.
  if (rows.data.length >= limit) {
    throw new Error(`TartanConnect returned ${rows.data.length} rows, which may be truncated.`);
  }

  const events = rows.data.flatMap((row, index) => {
    if (row.listingSeparator === "true") return [];
    if (!row.fields.includes("eventId")) {
      throw new Error(`TartanConnect row ${index} is not an event.`);
    }
    const named: Record<string, unknown> = {};
    for (const [position, name] of row.fields.split(",").entries()) {
      if (name) named[name] = row[`p${position}`] ?? null;
    }
    return [
      {
        eventId: named["eventId"],
        eventName: named["eventName"],
        eventDates:
          typeof named["eventDates"] === "string"
            ? htmlText(named["eventDates"])
            : named["eventDates"],
        eventCategory: named["eventCategory"],
        eventLocation: named["eventLocation"],
        clubName: named["clubName"],
      },
    ];
  });

  const result = tartanConnectEventsSchema.safeParse(events);
  if (!result.success) {
    // Paths and messages only: values can include signed-in event details.
    const issues = result.error.issues.map(
      (issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`,
    );
    throw new Error(`TartanConnect returned invalid events: ${issues.slice(0, 8).join("; ")}`);
  }
  return result.data;
}
