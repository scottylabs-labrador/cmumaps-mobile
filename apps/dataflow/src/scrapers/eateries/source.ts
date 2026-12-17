import { load } from "cheerio";

export interface ScrapedEatery {
  conceptId: number;
  name: string;
  location: string;
  description: string | null;
  imageUrl: string | null;
  menuUrl: string | null;
  hours: { start: number; end: number }[];
  publishedScheduleDates: string[];
}

const base = "https://apps.studentaffairs.cmu.edu/dining/conceptinfo/";
const months =
  "January February March April May June July August September October November December".split(
    " ",
  );
const minute = 60_000;
const day = 1440 * minute;
const zone = "America/New_York";
const localYear = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric" });
const offsetFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: zone,
  timeZoneName: "shortOffset",
});
const clean = (text: string) => text.replaceAll(/\s+/g, " ").trim();

function offsetAt(time: number) {
  const offset = offsetFormat.formatToParts(time).find((p) => p.type === "timeZoneName")?.value;
  if (!offset || !/^GMT-\d+$/.test(offset))
    throw new Error(`Unexpected Pittsburgh offset: ${offset}`);
  return Number(offset.slice(3)) * 60 * minute;
}

// Input encodes a Pittsburgh wall clock as UTC fields. Try the offsets on
// either side of a clock change. Choose the earlier repeated time in autumn
// and move a nonexistent spring time forward by the gap.
function instant(wall: number) {
  const before = offsetAt(wall - day);
  const after = offsetAt(wall + day);
  const early = wall - Math.max(before, after);
  return early + offsetAt(early) === wall ? early : wall - Math.min(before, after);
}

function clock(text: string) {
  const match = /^(1[0-2]|0?[1-9]):([0-5]\d)\s*(am|pm)$/i.exec(text);
  if (!match) throw new Error(`Invalid dining time: ${text}`);
  return (
    ((Number(match[1]) % 12) + (match[3]?.toLowerCase() === "pm" ? 12 : 0)) * 60 + Number(match[2])
  );
}

function parseSchedule(rows: string[], now: number) {
  if (!rows.length) throw new Error("Missing dining schedule");
  const hours: ScrapedEatery["hours"] = [];
  const dates = new Set<string>();
  for (const row of rows) {
    const match = /^\w+ (\w+) (\d{1,2}),\s*(.+)$/.exec(clean(row));
    const month = months.indexOf(match?.[1] ?? "");
    if (!match?.[3] || month < 0) throw new Error(`Invalid dining schedule row: ${row}`);
    const date = Number(match[2]);
    // Rows have no year. The listed week can straddle New Year's Day.
    const year = Number(localYear.format(now));
    const midnight = [year, year - 1, year + 1]
      .map((y) => Date.UTC(y, month, date))
      .reduce((a, b) => (Math.abs(a - now) <= Math.abs(b - now) ? a : b));
    if (new Date(midnight).getUTCMonth() !== month) throw new Error(`Invalid dining date: ${row}`);
    // The UTC fields here represent the published Pittsburgh calendar date.
    dates.add(new Date(midnight).toISOString().slice(0, 10));
    for (const part of match[3].split(/[,;]/).map((s) => s.trim())) {
      if (/^closed$/i.test(part)) continue;
      let start = 0;
      let end = 1440;
      if (!/^(open )?24 (hrs|hours)$/i.test(part)) {
        const range = part.split(/\s*-\s*/);
        if (range.length !== 2) throw new Error(`Invalid dining hours: ${part}`);
        start = clock(range[0] ?? "");
        end = clock(range[1] ?? "");
        if (end <= start) end += 1440;
      }
      hours.push({
        start: instant(midnight + start * minute),
        end: instant(midnight + end * minute),
      });
    }
  }
  // Touching intervals are one stretch of open time, such as a 24 hour day followed by another.
  const merged: ScrapedEatery["hours"] = [];
  for (const interval of hours.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push({ ...interval });
  }
  return { hours: merged, publishedScheduleDates: [...dates].sort() };
}

async function getPage(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`CMU Dining returned HTTP ${response.status} for ${url}`);
  const date = Date.parse(response.headers.get("date") ?? "");
  return { $: load(await response.text()), now: Number.isFinite(date) ? date : Date.now() };
}

function optionalUrl(value: string | undefined, pageBase: URL) {
  if (!value?.trim() || value.startsWith("#")) return null;
  const url = new URL(value, pageBase);
  return ["http:", "https:"].includes(url.protocol) ? url.href : null;
}

export async function fetchEateries(): Promise<ScrapedEatery[]> {
  const { $ } = await getPage(`${base}?page=listConcepts`);
  const ids = new Set<number>();
  for (const card of $(".conceptCards .card").toArray()) {
    // The footer link and the title's click handler both name the concept. Either will do.
    const link =
      $(card).find('a[href^="Concept/"]').attr("href") ??
      $(card).find('[onclick*="Concept/"]').attr("onclick");
    const id = Number(/Concept\/(\d+)\b/.exec(link ?? "")?.[1]);
    if (!Number.isSafeInteger(id) || id <= 0)
      throw new Error("Missing or invalid dining concept ID");
    if (ids.has(id)) throw new Error(`Duplicate dining concept ID: ${id}`);
    ids.add(id);
  }
  if (!ids.size) throw new Error("Empty CMU Dining directory");

  const eateries: ScrapedEatery[] = [];
  for (const conceptId of ids) {
    const url = `${base}Concept/${conceptId}`;
    const { $: detail, now } = await getPage(url);
    const root = detail(".conceptDetail");
    const name = clean(root.find(".title").text());
    const location = clean(
      root
        .find(".location")
        .text()
        .replace(/^\s*Location:\s*/i, ""),
    );
    if (!name || !location) throw new Error(`Missing dining name or location: ${url}`);
    const description = root.find(".description");
    description.find("p, br").append(" ");
    const pageBase = new URL(detail("base").attr("href") ?? url, url);
    eateries.push({
      conceptId,
      name,
      location,
      description: clean(description.text()) || null,
      imageUrl: optionalUrl(root.find(".conceptImage img").attr("src"), pageBase),
      menuUrl: optionalUrl(root.find("a#getMenu").attr("href"), pageBase),
      ...parseSchedule(
        root
          .find(".nextSevenSchedule .schedule li")
          .map((_, e) => detail(e).text())
          .get(),
        now,
      ),
    });
  }
  return eateries;
}
