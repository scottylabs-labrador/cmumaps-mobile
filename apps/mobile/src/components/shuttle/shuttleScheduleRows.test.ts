import { expect, test } from "vite-plus/test";
import {
  type ShuttleScheduleDays,
  formatShuttleScheduleDate,
  formatShuttleScheduleTime,
  getShuttleScheduleRows,
  getShuttleWeekDates,
  hasShuttleDepartures,
} from "./shuttleScheduleRows";

type ShuttleDay = ShuttleScheduleDays[number];

const minutes = (value: number) => value * 60;
const frequency = (start: number, end: number, headway: number, exact = true) => ({
  startSeconds: minutes(start),
  endSeconds: minutes(end),
  headwaySeconds: minutes(headway),
  exact,
});

const day = (fields: Partial<ShuttleDay>): ShuttleDay => ({
  date: "2026-12-21",
  hasService: true,
  departures: [],
  frequencies: [],
  ...fields,
});

test("merges exact and fixed departures, deduplicating timestamps and excluding the window end", () => {
  const rows = getShuttleScheduleRows(
    day({
      departures: [minutes(415), minutes(390), minutes(375), minutes(390)],
      frequencies: [frequency(380, 410, 10), frequency(380, 400, 20)],
    }),
  );
  expect(rows).toEqual(
    [375, 380, 390, 400, 415].map((minute) => ({ kind: "departure", time: minutes(minute) })),
  );
});

test("keeps approximate windows intact and shows gaps only between disjoint windows", () => {
  const schedule = day({
    departures: [minutes(410)],
    frequencies: [
      frequency(525, 550, 5, false),
      frequency(450, 510, 30),
      frequency(420, 460, 15, false),
      frequency(500, 512, 12, false),
      frequency(512, 513, 1, false),
    ],
  });
  expect(getShuttleScheduleRows(schedule)).toEqual([
    { kind: "departure", time: minutes(410) },
    { kind: "approximate", start: minutes(420), end: minutes(460), headway: minutes(15) },
    { kind: "departure", time: minutes(450) },
    { kind: "departure", time: minutes(480) },
    { kind: "approximate", start: minutes(500), end: minutes(512), headway: minutes(12) },
    { kind: "approximate", start: minutes(512), end: minutes(513), headway: minutes(1) },
    { kind: "gap", start: minutes(513) },
    { kind: "approximate", start: minutes(525), end: minutes(550), headway: minutes(5) },
  ]);
});

test("does not infer gaps from fixed departures or mark gaps that contain a fixed departure", () => {
  expect(getShuttleScheduleRows(day({ departures: [0, minutes(1439)] }))).toEqual([
    { kind: "departure", time: 0 },
    { kind: "departure", time: minutes(1439) },
  ]);
  expect(
    getShuttleScheduleRows(
      day({
        departures: [minutes(80)],
        frequencies: [frequency(0, 60, 60), frequency(120, 180, 60)],
      }),
    ),
  ).not.toContainEqual(expect.objectContaining({ kind: "gap" }));
});

test("uses the exception-adjusted schedule and requires a published departure or valid window", () => {
  const removed = day({ date: "2026-12-24", hasService: false });
  expect(hasShuttleDepartures(removed)).toBe(false);
  expect(getShuttleScheduleRows(removed)).toEqual([{ kind: "noService" }]);
  const added = day({ date: "2026-12-26", frequencies: [frequency(360, 390, 12, false)] });
  expect(hasShuttleDepartures(added)).toBe(true);
  expect(getShuttleScheduleRows(added)).toHaveLength(1);

  const empty = day({ frequencies: [frequency(360, 390, 0), frequency(390, 390, 12)] });
  expect(hasShuttleDepartures(empty)).toBe(false);
  expect(getShuttleScheduleRows(empty)).toEqual([{ kind: "noService" }]);
});

test("keeps overnight departures ordered on the original service date and labels midnight", () => {
  expect(
    getShuttleScheduleRows(
      day({
        departures: [minutes(1440 + 25), minutes(1435)],
        frequencies: [frequency(1430, 1440 + 30, 30)],
      }),
    ),
  ).toEqual(
    [1430, 1435, 1460, 1465].map((minute) => ({ kind: "departure", time: minutes(minute) })),
  );
  expect(formatShuttleScheduleTime(minutes(1435))).toBe("11:55 PM");
  expect(formatShuttleScheduleTime(minutes(1440))).toBe("12:00 AM (next day)");
  expect(formatShuttleScheduleTime(minutes(1440 + 25))).toBe("12:25 AM (next day)");
});

test("keeps Pittsburgh calendar dates stable through DST and month boundaries", () => {
  expect(getShuttleWeekDates("2026-03-02").at(-1)).toEqual({
    date: "2026-03-08",
    weekday: "S",
    dayOfMonth: 8,
    label: "Sunday, March 8",
  });
  expect(getShuttleWeekDates("2026-12-28").map(({ dayOfMonth }) => dayOfMonth)).toEqual([
    28, 29, 30, 31, 1, 2, 3,
  ]);
  expect(formatShuttleScheduleDate("2027-01-01")).toBe("Friday, January 1");
});
