import type { components } from "../../../../server/build/swagger";

export type ShuttleScheduleDays = components["schemas"]["ShuttleWeek"]["days"];
type ShuttleDay = ShuttleScheduleDays[number];
type Frequency = ShuttleDay["frequencies"][number];

type ScheduleRow =
  | { kind: "departure"; time: number }
  | { kind: "approximate"; start: number; end: number; headway: number }
  | { kind: "gap"; start: number }
  | { kind: "noService" };

const validTime = (seconds: number) => Number.isSafeInteger(seconds) && seconds >= 0;
const validFrequency = ({ startSeconds, endSeconds, headwaySeconds }: Frequency) =>
  validTime(startSeconds) &&
  validTime(endSeconds) &&
  endSeconds > startSeconds &&
  Number.isSafeInteger(headwaySeconds) &&
  headwaySeconds > 0;

export const hasShuttleDepartures = (day: ShuttleDay) =>
  day.departures.some(validTime) || day.frequencies.some(validFrequency);

export function getShuttleScheduleRows(day: ShuttleDay): ScheduleRow[] {
  const departures = new Set(day.departures.filter(validTime));
  const approximate: Extract<ScheduleRow, { kind: "approximate" }>[] = [];
  const gaps: Extract<ScheduleRow, { kind: "gap" }>[] = [];
  const frequencies = day.frequencies
    .filter(validFrequency)
    .sort((a, b) => a.startSeconds - b.startSeconds);

  let serviceThrough: number | undefined;
  for (const { startSeconds, endSeconds, headwaySeconds, exact } of frequencies) {
    const gapStart = serviceThrough;
    // Only published windows bound gaps. A fixed departure inside one means
    // the whole interval cannot be labeled no service.
    if (
      gapStart !== undefined &&
      gapStart < startSeconds &&
      !day.departures.some((time) => validTime(time) && time >= gapStart && time < startSeconds)
    ) {
      gaps.push({ kind: "gap", start: gapStart });
    }
    serviceThrough = Math.max(serviceThrough ?? endSeconds, endSeconds);

    if (exact) {
      for (let time = startSeconds; time < endSeconds; time += headwaySeconds) {
        departures.add(time);
      }
    } else {
      approximate.push({
        kind: "approximate",
        start: startSeconds,
        end: endSeconds,
        headway: headwaySeconds,
      });
    }
  }

  const rows = [
    ...Array.from(departures, (time) => ({ kind: "departure", time }) as const),
    ...approximate,
    ...gaps,
  ];
  if (!rows.length) return [{ kind: "noService" }];

  const rowTime = (row: (typeof rows)[number]) => (row.kind === "departure" ? row.time : row.start);
  return rows.sort((a, b) => rowTime(a) - rowTime(b));
}

const daySeconds = 86_400;

export function formatShuttleScheduleTime(seconds: number) {
  const hour = Math.floor(seconds / 3600) % 24;
  const minute = String(Math.floor(seconds / 60) % 60).padStart(2, "0");
  const second = seconds % 60;
  const clock = `${hour % 12 || 12}:${minute}${second ? `:${String(second).padStart(2, "0")}` : ""}`;
  const offset = Math.floor(seconds / daySeconds);
  const dayLabel = offset === 1 ? " (next day)" : offset > 1 ? ` (+${offset} days)` : "";
  return `${clock} ${hour < 12 ? "AM" : "PM"}${dayLabel}`;
}

const calendarZone = "UTC";
const narrowWeekday = new Intl.DateTimeFormat("en-US", {
  weekday: "narrow",
  timeZone: calendarZone,
});
const fullDate = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: calendarZone,
});

const serviceDateAsUtc = (date: string) => new Date(`${date}T00:00:00Z`);

export const formatShuttleScheduleDate = (date: string) => fullDate.format(serviceDateAsUtc(date));

export function getShuttleWeekDates(weekStart: string) {
  // ISO service dates are Pittsburgh calendar labels, not times in the device's time zone.
  const date = serviceDateAsUtc(weekStart);
  return Array.from({ length: 7 }, () => {
    const result = {
      date: date.toISOString().slice(0, 10),
      weekday: narrowWeekday.format(date),
      dayOfMonth: date.getUTCDate(),
      label: fullDate.format(date),
    };
    date.setUTCDate(date.getUTCDate() + 1);
    return result;
  });
}
