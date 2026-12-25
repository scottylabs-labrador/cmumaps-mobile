import { describe, expect, test } from "vite-plus/test";
import { eventsListUrl, htmlText, parseEventRows } from "./events.ts";

const eventFields =
  "date_separator,eventId,eventName,eventDates,eventCategory,eventLocation,clubName,eventUrl,eventTags";

const event = (id: string, name: string, dates: string) => ({
  fields: eventFields,
  listingSeparator: null,
  p0: "false",
  p1: id,
  p2: name,
  p3: dates,
  p4: "Academic",
  p5: "Gates Hillman 1115",
  p6: "CMU Robotics Club",
  p7: `/rsvp_boot?id=${id}`,
  p8: "<p><a>Academic</a></p>",
});

const separator = {
  fields: "date_separator,date_text,displayType,all_results_hidden,",
  listingSeparator: "true",
  p0: "true",
  p1: "Ongoing",
  p2: "separator",
  p3: "False",
  p4: null,
};

const dates =
  "<p style='margin:0;'>Sat, Dec 26, 2026</p><p style='margin:0;'>5 PM &ndash; 6 PM</p>";

describe("parseEventRows", () => {
  test("keeps only the six named fields and drops separator rows", () => {
    const events = parseEventRows([separator, event("1", "Robot Night", dates)]);
    expect(events).toEqual([
      {
        eventId: "1",
        eventName: "Robot Night",
        eventDates: "Sat, Dec 26, 2026 5 PM \u2013 6 PM",
        eventCategory: "Academic",
        eventLocation: "Gates Hillman 1115",
        clubName: "CMU Robotics Club",
      },
    ]);
  });

  test("preserves source order", () => {
    const events = parseEventRows([
      event("2", "Second", dates),
      separator,
      event("1", "First", dates),
    ]);
    expect(events.map((e) => e.eventId)).toEqual(["2", "1"]);
  });

  test("rejects a response that is not a list of rows", () => {
    expect(() => parseEventRows({ rows: [] })).toThrow("unrecognized event list");
  });

  test("rejects a full page, which may hide more events", () => {
    expect(() => parseEventRows([event("1", "A", dates), event("2", "B", dates)], 2)).toThrow(
      "may be truncated",
    );
  });

  test("rejects a non-separator row without an eventId field", () => {
    const row = { fields: "date_separator,other", listingSeparator: null, p0: "x", p1: "y" };
    expect(() => parseEventRows([row])).toThrow("is not an event");
  });

  test("rejects duplicate event IDs", () => {
    expect(() => parseEventRows([event("1", "A", dates), event("1", "B", dates)])).toThrow(
      "Duplicate TartanConnect event: 1",
    );
  });

  test("reports the failing path without echoing event values", () => {
    const row = { ...event("1", "Secret Name", dates), p2: null };
    let message = "";
    try {
      parseEventRows([row]);
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toContain("0.eventName");
    expect(message).not.toContain("Secret");
  });
});

describe("htmlText", () => {
  test("joins paragraphs with a space and decodes entities", () => {
    expect(htmlText("<p>Mon, Nov 30, 2026 1:00 PM</p><p>Thu, Dec 31, 2026 12:00 PM</p>")).toBe(
      "Mon, Nov 30, 2026 1:00 PM Thu, Dec 31, 2026 12:00 PM",
    );
    expect(htmlText("<p>5 PM &ndash; 6 PM</p>")).toBe("5 PM \u2013 6 PM");
  });

  test("falls back to plain text without paragraphs and collapses whitespace", () => {
    expect(htmlText("  Online\n   Event  ")).toBe("Online Event");
  });
});

describe("eventsListUrl", () => {
  test("requests a single page with the limit and no search term", () => {
    const url = new URL(eventsListUrl(5000));
    expect(url.origin + url.pathname).toBe(
      "https://tartanconnect.cmu.edu/mobile_ws/v17/mobile_events_list",
    );
    expect(url.searchParams.get("range")).toBe("0");
    expect(url.searchParams.get("limit")).toBe("5000");
    expect(url.searchParams.get("search_word")).toBe("");
  });
});
