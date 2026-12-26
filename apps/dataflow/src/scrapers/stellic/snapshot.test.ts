import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { STELLIC_COURSES_KEY } from "../../schemas/stellic-courses.ts";
import {
  DEFAULT_BATCH_PAUSE_MS,
  DEFAULT_BATCH_SIZE,
  DEFAULT_CONCURRENCY,
  PITTSBURGH_CAMPUS_ID,
} from "./client.ts";
import type { StellicSession } from "./session.ts";
import {
  parseStellicCliArgs,
  publishStellicCourses,
  resolveTargetTerm,
  runStellicWithSession,
} from "./snapshot.ts";

const xssi = (value: unknown) => `)]}',\n${JSON.stringify(value)}`;
const toUrl = (input: string | URL | Request) =>
  new URL(input instanceof Request ? input.url : input);

const session: StellicSession = {
  credentials: { cookie: "csrftoken=tok; sessionid=abc", csrfToken: "tok" },
  profile: {
    planId: "plan-123",
    termJoined: { semester: 1, year: 2023 },
    currentSemester: 2,
    currentYear: 2027,
  },
};

const sampleCourses = {
  "15-112": [
    {
      course: {
        id: 5637,
        code: "15-112",
        name: "Fundamentals of Programming",
        units: 12,
      },
      section_groups: [
        {
          group_name: "Lecture",
          sections: [
            {
              id: 1001,
              name: "1",
              start_date: "2027-01-11",
              end_date: "2027-04-30",
              timings: [
                {
                  time: { start: "09:30AM", end: "10:50AM", campus_timezone: "EST" },
                  days: ["tuesday", "thursday"],
                  building: "DH",
                  room: "2210",
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

describe("parseStellicCliArgs", () => {
  test("applies defaults and parses overrides", () => {
    expect(parseStellicCliArgs([])).toEqual({
      semester: undefined,
      physicalYear: undefined,
      campusId: PITTSBURGH_CAMPUS_ID,
      concurrency: DEFAULT_CONCURRENCY,
      batchSize: DEFAULT_BATCH_SIZE,
      batchPauseMs: DEFAULT_BATCH_PAUSE_MS,
      outPath: undefined,
      limit: undefined,
      cookieFile: undefined,
      headed: false,
    });

    expect(
      parseStellicCliArgs([
        "--semester",
        "spring",
        "--year",
        "2027",
        "--campus",
        "all",
        "--concurrency",
        "2",
        "--batch-size",
        "100",
        "--batch-pause-ms",
        "0",
        "--out",
        "/tmp/out.json",
        "--limit",
        "5",
        "--cookie-file",
        "/tmp/cookie.txt",
        "--headed",
      ]),
    ).toEqual({
      semester: 2,
      physicalYear: 2027,
      campusId: null,
      concurrency: 2,
      batchSize: 100,
      batchPauseMs: 0,
      outPath: "/tmp/out.json",
      limit: 5,
      cookieFile: "/tmp/cookie.txt",
      headed: true,
    });
  });

  test("requires --out when --limit is set", () => {
    expect(() => parseStellicCliArgs(["--limit", "10"])).toThrow("--limit requires --out");
  });

  test("rejects unknown arguments", () => {
    expect(() => parseStellicCliArgs(["--bogus"])).toThrow("Unknown Stellic CLI argument");
  });
});

describe("publishStellicCourses and runStellicWithSession", () => {
  test("resolves default current term and computes logical year", () => {
    expect(resolveTargetTerm(session, { campusId: 1 })).toEqual({
      semester: 2,
      physicalYear: 2027,
      logicalYear: 4,
      campusId: 1,
      planId: "plan-123",
    });
  });

  test("writes canonically ordered minified JSON to S3 and verifies read-back", async () => {
    const stored = new Map<string, string>();
    const writeJson = vi.fn(async (key: string, body: string) => {
      stored.set(key, body);
    });
    const readBytes = vi.fn(async (key: string) => new TextEncoder().encode(stored.get(key) ?? ""));

    const unsorted = {
      "95-851": [
        {
          section_groups: sampleCourses["15-112"][0]!.section_groups,
          course: {
            z_extra: true,
            units: 12,
            a_extra: 1,
            name: "Course",
            code: "95-851",
            id: 999,
          },
        },
      ],
      "15-112": sampleCourses["15-112"],
    };

    await expect(publishStellicCourses(unsorted, { writeJson, readBytes })).resolves.toBe(2);
    const body = writeJson.mock.calls[0]?.[1] ?? "";
    const parsed = JSON.parse(body) as Record<string, Array<{ course: Record<string, unknown> }>>;
    expect(Object.keys(parsed)).toEqual(["15-112", "95-851"]);
    expect(Object.keys(parsed["95-851"]![0]!)).toEqual(["course", "section_groups"]);
    expect(Object.keys(parsed["95-851"]![0]!.course)).toEqual([
      "id",
      "code",
      "name",
      "units",
      "a_extra",
      "z_extra",
    ]);
    expect(writeJson).toHaveBeenCalledExactlyOnceWith(STELLIC_COURSES_KEY, body);
  });

  test("fails when S3 read-back bytes do not match", async () => {
    const writeJson = vi.fn(async () => {});
    const readBytes = vi.fn(async () => new TextEncoder().encode("{}"));

    await expect(publishStellicCourses(sampleCourses, { writeJson, readBytes })).rejects.toThrow(
      "Read-back verification failed",
    );
  });

  test("scrapes and writes minified JSON to a local file with --out", async () => {
    const dir = await mkdtemp(join(tmpdir(), "stellic-test-"));
    const outPath = join(dir, "stellic.json");
    try {
      const fetchImpl = vi.fn(async (input: string | URL | Request) => {
        const url = toUrl(input);
        if (url.pathname === "/planner/searchcourses/") {
          return new Response(
            xssi({
              success: true,
              data_list: [{ code: "15-112" }],
              num_matches: 1,
              last_page: true,
            }),
            { status: 200 },
          );
        }
        return new Response(xssi({ success: true, data_list: sampleCourses["15-112"] }), {
          status: 200,
        });
      });

      const summary = await runStellicWithSession(
        session,
        { outPath },
        { campusId: 1, concurrency: 2, batchSize: 10, batchPauseMs: 0 },
        { fetchImpl, sleep: async () => {}, warn: async () => {} },
      );

      expect(summary).toEqual({ courseCount: 1, failedCodes: [], emptyCodes: [] });
      const written = await readFile(outPath, "utf8");
      expect(written).toBe(JSON.stringify(sampleCourses));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
