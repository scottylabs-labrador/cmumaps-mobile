import { z } from "zod";
import {
  twentyFiveLiveRoomsSchema,
  twentyFiveLiveSpaceSourceSchema,
  TWENTY_FIVE_LIVE_ROOMS_KEY,
} from "../../schemas/25live-rooms.ts";
import { postSlackFailure, postSlackWarning } from "../../utils/slack.ts";
import { SPACES_PATH, with25LiveSession } from "./browser.ts";

export const RESERVATIONS_KEY = "reservations.json";

const job = "@cmumaps/25live";

const dateInPittsburgh = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function calendarPath(now: Date) {
  // Do calendar arithmetic in UTC after resolving the local date, so DST cannot shift a day.
  const date = new Date(`${dateInPittsburgh.format(now)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  const start = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 13);
  const end = date.toISOString().slice(0, 10);
  return `home/calendar/calendardata.json?mode=pro&start_dt=${start}&end_dt=${end}&compsubject=location`;
}

const spacesResponse = z.object({
  spaces: z.object({
    space: z.array(twentyFiveLiveSpaceSourceSchema).min(1),
    count: z.number().int().nonnegative().optional(),
  }),
});

function leafIssues(issues: readonly z.core.$ZodIssue[], prefix: PropertyKey[] = []): string[] {
  return issues.flatMap((issue) => {
    const path = [...prefix, ...issue.path];
    if (issue.code === "invalid_union" && issue.errors.length > 0) {
      return issue.errors.flatMap((branch) => leafIssues(branch, path));
    }
    return [`${path.map(String).join(".") || "(root)"}: ${issue.message}`];
  });
}

// Paths and messages only: values can include private 25Live data.
function describeIssues(error: z.ZodError) {
  const issues = [...new Set(leafIssues(error.issues))];
  const shown = issues.slice(0, 8);
  const more = issues.length > shown.length ? ` (+${issues.length - shown.length} more)` : "";
  return `${shown.join("; ")}${more}`;
}

export function refreshRooms(previous: unknown, response: unknown) {
  const existing = twentyFiveLiveRoomsSchema.safeParse(previous);
  if (!existing.success) {
    throw new Error(
      `The existing S3 25Live room mappings are invalid: ${describeIssues(existing.error)}`,
    );
  }
  const result = spacesResponse.safeParse(response);
  if (!result.success) {
    throw new Error(`25Live returned invalid or empty space data: ${describeIssues(result.error)}`);
  }
  const { space: entries, count } = result.data.spaces;
  if (
    (count !== undefined && count !== entries.length) ||
    new Set(entries.map(({ space_id }) => space_id)).size !== entries.length
  ) {
    throw new Error("25Live returned incomplete or duplicate space data.");
  }

  const rooms: z.infer<typeof twentyFiveLiveRoomsSchema> = {};
  const unmapped: number[] = [];
  for (const { space_id, ...fields } of entries) {
    const id = String(space_id);
    const match = existing.data[id];
    if (match) rooms[id] = { mapTarget: match.mapTarget, ...fields };
    else unmapped.push(space_id);
  }
  if (!Object.keys(rooms).length) {
    throw new Error("No 25Live spaces matched the existing room mappings.");
  }
  return { rooms, unmapped: unmapped.sort((a, b) => a - b) };
}

const timestamp = z.iso.datetime({ offset: true });
const reservation = z.looseObject({
  reservation_id: z.number().int().positive(),
  reservation_start_dt: timestamp,
  reservation_end_dt: timestamp,
  spaces: z.looseObject({ space_id: z.number().int().positive() }),
  event: z.looseObject({ event_id: z.number().int().positive() }),
});
const calendarResponse = z.object({
  space_reservations: z.object({
    engine: z.literal("accl"),
    pubdate: timestamp,
    space_reservation: z.array(reservation).optional(),
  }),
});

export function groupReservations(response: unknown) {
  const result = calendarResponse.safeParse(response);
  if (!result.success) throw new Error("25Live returned an unrecognized reservation calendar.");
  const rows = result.data.space_reservations.space_reservation ?? [];
  const reservations: Record<string, z.infer<typeof reservation>[]> = {};
  for (const row of rows) {
    const spaces = { ...row.spaces };
    delete spaces["space_favorite"];
    (reservations[String(spaces.space_id)] ??= []).push({ ...row, spaces });
  }
  return { reservations, count: rows.length };
}

type ReadEndpoint = (path: string, operation: string) => Promise<unknown>;

export async function refresh25Live(
  dependencies: {
    withSession: <T>(read: (endpoint: ReadEndpoint) => Promise<T>) => Promise<T>;
    readJson: (key: string) => Promise<unknown>;
    writeJson: (key: string, body: string) => Promise<unknown>;
    warnUnmapped: (ids: number[]) => Promise<void>;
  },
  now: Date,
) {
  const { withSession, readJson, writeJson, warnUnmapped } = dependencies;
  const { rooms, unmapped, reservations, count } = await withSession(async (read) => {
    const source = await read(SPACES_PATH, "spaces");
    const previous = await readJson(TWENTY_FIVE_LIVE_ROOMS_KEY);
    const refreshed = refreshRooms(previous, source);
    const calendar = groupReservations(await read(calendarPath(now), "reservation calendar"));
    return { ...refreshed, ...calendar };
  });
  if (unmapped.length) {
    try {
      await warnUnmapped(unmapped);
    } catch {
      console.error("Could not send the unmapped 25Live location alert.");
    }
  }
  await writeJson(TWENTY_FIVE_LIVE_ROOMS_KEY, JSON.stringify(rooms));
  try {
    await writeJson(RESERVATIONS_KEY, JSON.stringify(reservations));
  } catch {
    throw new Error("Published 25live-rooms.json, but could not publish reservations.json to S3.");
  }
  return { roomCount: Object.keys(rooms).length, reservationCount: count };
}

async function main() {
  const { PROFILE_DIR: profile, ANDREW_ID: username, ANDREW_PASSWORD: password } = Bun.env;
  if (!profile) throw new Error("The 25Live scraper requires PROFILE_DIR.");
  const credentials = username && password ? { username, password } : undefined;
  const { createS3Client, readS3Env } = await import("../../utils/s3.ts");
  const { readJson, writeJson } = createS3Client(readS3Env());
  const { roomCount, reservationCount } = await refresh25Live(
    {
      withSession: (read) => with25LiveSession({ profile, credentials }, read),
      readJson,
      writeJson,
      warnUnmapped: async (ids) => {
        const shown = ids.slice(0, 50).join(", ");
        const suffix = ids.length > 50 ? ` (+${ids.length - 50} more)` : "";
        const warning = `${ids.length} 25Live locations have no map target. Add mappings for space IDs: ${shown}${suffix}.`;
        console.warn(warning);
        await postSlackWarning(job, warning);
      },
    },
    new Date(),
  );
  console.log(
    `Published ${roomCount} mapped 25Live locations and ${reservationCount} reservations.`,
  );
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "25Live scraper failed.");
    await postSlackFailure(job, 1, error);
    process.exitCode = 1;
  }
}
