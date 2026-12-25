import { describe, expect, test, vi } from "vite-plus/test";
import { stellicCoursesSchema } from "../../schemas/stellic-courses.ts";
import {
  assertSectionsMatchTerm,
  computeLogicalYear,
  courseSectionsUrl,
  createStellicRequester,
  extractCsrfToken,
  fetchStudentProfile,
  fetchTermCourseCodes,
  parseRetryAfterMs,
  parseSemester,
  sanitizeCourseEntries,
  scrapeStellicCourses,
  searchCoursesUrl,
  StellicAuthError,
  type StellicTargetTerm,
  stripXssi,
} from "./client.ts";

const term: StellicTargetTerm = {
  semester: 2,
  physicalYear: 2027,
  logicalYear: 4,
  campusId: 1,
  planId: "plan-123",
};

const xssi = (value: unknown) => `)]}',\n${JSON.stringify(value)}`;

const toUrl = (input: string | URL | Request) =>
  new URL(input instanceof Request ? input.url : input);

const makeRawEntry = (code: string, startDate = "2027-01-11") => ({
  current: true,
  course: {
    id: 5637,
    code,
    name: "Fundamentals of Programming",
    units: 12,
    is_registered: true,
    registration_status: "registered",
    semester: 2,
    year: 4,
    start_usem: { semester: 2, year: 4 },
    sub_semester: null,
  },
  section_groups: [
    {
      group_name: "Lecture",
      sections: [
        {
          id: 1001,
          name: "1",
          start_date: startDate,
          end_date: "2027-04-30",
          allow_drop: true,
          allow_register: false,
          has_student_permission: false,
          is_eligible_for_drop: true,
          is_eligible_for_swap: false,
          show_warning: false,
          timings: [
            {
              time: { start: "09:30AM", end: "10:50AM", campus_timezone: "EST" },
              days: ["tuesday", "thursday"],
              building: "DH",
              room: "2210",
              start_date: null,
              end_date: null,
            },
          ],
        },
      ],
    },
  ],
});

describe("term and cookie helpers", () => {
  test("computes logical year across Fall, Spring, and Summer", () => {
    const joined = { semester: 1 as const, year: 2023 };
    expect(computeLogicalYear(joined, { semester: 1, physicalYear: 2023 })).toBe(1);
    expect(computeLogicalYear(joined, { semester: 2, physicalYear: 2024 })).toBe(1);
    expect(computeLogicalYear(joined, { semester: 3, physicalYear: 2024 })).toBe(1);
    expect(computeLogicalYear(joined, { semester: 2, physicalYear: 2026 })).toBe(3);
    expect(computeLogicalYear(joined, { semester: 1, physicalYear: 2026 })).toBe(4);
    expect(computeLogicalYear(joined, { semester: 2, physicalYear: 2027 })).toBe(4);

    // Student who joined in Spring 2024 starts in AY 2023.
    expect(
      computeLogicalYear({ semester: 2, year: 2024 }, { semester: 2, physicalYear: 2027 }),
    ).toBe(4);
  });

  test("parses semester names and numbers", () => {
    expect(parseSemester("1")).toBe(1);
    expect(parseSemester("Fall")).toBe(1);
    expect(parseSemester("2")).toBe(2);
    expect(parseSemester("spring")).toBe(2);
    expect(parseSemester("3")).toBe(3);
    expect(parseSemester("SUMMER")).toBe(3);
    expect(() => parseSemester("winter")).toThrow("Invalid semester");
  });

  test("extracts csrftoken from Cookie header", () => {
    expect(extractCsrfToken("a=1; csrftoken=tok123; sessionid=abc")).toBe("tok123");
    expect(() => extractCsrfToken("sessionid=abc")).toThrow(StellicAuthError);
  });

  test("strips XSSI prefix and rejects non-XSSI responses", () => {
    expect(stripXssi(')]}\',\n{"ok":true}', "test")).toBe('{"ok":true}');
    expect(() => stripXssi("<html>login</html>", "test")).toThrow(StellicAuthError);
  });

  test("parses Retry-After header in seconds or HTTP date", () => {
    expect(parseRetryAfterMs("90", 1_000)).toBe(90_000);
    expect(
      parseRetryAfterMs(
        "Fri, 25 Dec 2026 21:02:00 GMT",
        Date.parse("Fri, 25 Dec 2026 21:00:00 GMT"),
      ),
    ).toBe(120_000);
    expect(parseRetryAfterMs(null)).toBeUndefined();
  });

  test("builds searchcourses and getcoursesections URLs", () => {
    const searchUrl = new URL(searchCoursesUrl(term, 40));
    expect(searchUrl.pathname).toBe("/planner/searchcourses/");
    expect(searchUrl.searchParams.get("mode")).toBe("search");
    expect(searchUrl.searchParams.get("from")).toBe("40");
    expect(searchUrl.searchParams.get("size")).toBe("20");
    expect(JSON.parse(searchUrl.searchParams.get("offerings") ?? "{}")).toEqual({
      campus_id: 1,
      usems: [{ semester: 2, physical_year: 2027, logical_year: 4 }],
      operator: "OR",
    });

    const secUrl = new URL(courseSectionsUrl(term, "15-112"));
    expect(secUrl.pathname).toBe("/planner/getcoursesections/");
    expect(secUrl.searchParams.get("course_code")).toBe("15-112");
    expect(secUrl.searchParams.get("sem_id")).toBe("2");
    expect(secUrl.searchParams.get("physical_year")).toBe("2027");
    expect(secUrl.searchParams.get("year")).toBe("4");
  });
});

describe("sanitization, term validation, and schema", () => {
  test("strips all per-student fields while preserving schedule fields", () => {
    const [clean] = sanitizeCourseEntries([makeRawEntry("15-112")]);
    expect(clean).toBeDefined();
    expect(clean).not.toHaveProperty("current");
    expect(clean!.course).not.toHaveProperty("is_registered");
    expect(clean!.course).not.toHaveProperty("registration_status");
    expect(clean!.course).not.toHaveProperty("semester");
    expect(clean!.course).not.toHaveProperty("year");
    expect(clean!.course).not.toHaveProperty("start_usem");
    expect(clean!.course).not.toHaveProperty("sub_semester");

    const section = clean!.section_groups[0]!.sections[0]!;
    expect(section).not.toHaveProperty("allow_drop");
    expect(section).not.toHaveProperty("allow_register");
    expect(section).not.toHaveProperty("has_student_permission");
    expect(section).not.toHaveProperty("is_eligible_for_drop");
    expect(section).not.toHaveProperty("is_eligible_for_swap");
    expect(section).not.toHaveProperty("show_warning");
    expect(section.timings?.[0]?.building).toBe("DH");
    expect(section.timings?.[0]?.room).toBe("2210");

    expect(() => stellicCoursesSchema.parse({ "15-112": [clean] })).not.toThrow();
  });

  test("rejects unsanitized personal fields, mismatched keys, and empty snapshots", () => {
    const raw = makeRawEntry("15-112");
    const [clean] = sanitizeCourseEntries([raw]);
    expect(() => stellicCoursesSchema.parse({})).toThrow();
    expect(() => stellicCoursesSchema.parse({ "15-112": [raw] })).toThrow();
    expect(() => stellicCoursesSchema.parse({ "15-122": [clean] })).toThrow();
  });

  test("rejects section start_date outside the requested term", () => {
    const fallEntry = makeRawEntry("15-112", "2026-08-31");
    expect(() =>
      assertSectionsMatchTerm("15-112", [fallEntry], { semester: 2, physicalYear: 2027 }),
    ).toThrow("does not match Spring 2027");
  });
});

describe("requester, pagination, pacing, and failure handling", () => {
  test("fetches student profile", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          xssi({
            default_plan_id: "plan-123",
            term_joined: { semester: 1, year: 2023 },
            current_semester: 2,
            current_year: 2027,
          }),
          { status: 200 },
        ),
    );
    const requester = createStellicRequester(
      { cookie: "csrftoken=tok; sessionid=abc", csrfToken: "tok" },
      { fetchImpl, sleep: async () => {} },
    );
    const profile = await fetchStudentProfile(requester);
    expect(profile).toEqual({
      planId: "plan-123",
      termJoined: { semester: 1, year: 2023 },
      currentSemester: 2,
      currentYear: 2027,
    });
  });

  test("handles HTTP 429 with shared cooldown and concurrency step-down", async () => {
    let clock = 0;
    const sleeps: number[] = [];
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("", { status: 429, headers: { "Retry-After": "45" } });
      }
      return new Response(xssi({ success: true, data_list: [], num_matches: 0, last_page: true }), {
        status: 200,
      });
    });

    const requester = createStellicRequester(
      { cookie: "csrftoken=tok; sessionid=abc", csrfToken: "tok" },
      {
        concurrency: 4,
        fetchImpl,
        now: () => clock,
        sleep: async (ms) => {
          sleeps.push(ms);
          clock += ms;
        },
        log: () => {},
      },
    );

    await fetchTermCourseCodes(requester, term);
    expect(calls).toBe(2);
    expect(sleeps).toEqual([45_000]);
    expect(requester.getConcurrency()).toBe(2);
  });

  test("aborts immediately on redirect to login without retrying", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 302 }));
    const requester = createStellicRequester(
      { cookie: "csrftoken=tok; sessionid=abc", csrfToken: "tok" },
      { fetchImpl, sleep: async () => {} },
    );

    await expect(fetchTermCourseCodes(requester, term)).rejects.toThrow(StellicAuthError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("paginates searchcourses, pauses between batches, and tolerates <= 1% failures", async () => {
    const totalCourses = 100;
    const codes = Array.from({ length: totalCourses }, (_, i) => `15-${String(100 + i)}`);
    const sleeps: number[] = [];

    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = toUrl(input);
      if (url.pathname === "/planner/searchcourses/") {
        const from = Number(url.searchParams.get("from"));
        const slice = codes.slice(from, from + 20);
        return new Response(
          xssi({
            success: true,
            data_list: slice.map((code) => ({ code })),
            num_matches: totalCourses,
            last_page: from + 20 >= totalCourses,
          }),
          { status: 200 },
        );
      }
      if (url.pathname === "/planner/getcoursesections/") {
        const code = url.searchParams.get("course_code")!;
        if (code === "15-100") {
          return new Response("", { status: 400 });
        }
        if (code === "15-101") {
          return new Response(xssi({ success: true, data_list: [] }), { status: 200 });
        }
        return new Response(xssi({ success: true, data_list: [makeRawEntry(code)] }), {
          status: 200,
        });
      }
      return new Response("", { status: 404 });
    });

    const requester = createStellicRequester(
      { cookie: "csrftoken=tok; sessionid=abc", csrfToken: "tok" },
      { concurrency: 4, fetchImpl, sleep: async () => {}, log: () => {} },
    );

    const result = await scrapeStellicCourses(requester, term, {
      batchSize: 40,
      batchPauseMs: 60_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      log: () => {},
    });

    // 100 courses in batches of 40 = 3 batches -> 1 pause after discovery + 2 between batches.
    expect(sleeps).toEqual([60_000, 60_000, 60_000]);
    expect(result.totalCodes).toBe(100);
    expect(result.failedCodes).toEqual(["15-100"]);
    expect(result.emptyCodes).toEqual(["15-101"]);
    expect(Object.keys(result.courses)).toHaveLength(98);
    expect(result.courses["15-102"]?.[0]?.course.code).toBe("15-102");
  });

  test("aborts when per-course failures exceed 1% threshold", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = toUrl(input);
      if (url.pathname === "/planner/searchcourses/") {
        return new Response(
          xssi({
            success: true,
            data_list: [{ code: "15-112" }, { code: "15-122" }],
            num_matches: 2,
            last_page: true,
          }),
          { status: 200 },
        );
      }
      const code = url.searchParams.get("course_code")!;
      if (code === "15-112") return new Response("", { status: 400 });
      return new Response(xssi({ success: true, data_list: [makeRawEntry(code)] }), {
        status: 200,
      });
    });

    const requester = createStellicRequester(
      { cookie: "csrftoken=tok; sessionid=abc", csrfToken: "tok" },
      { fetchImpl, sleep: async () => {}, log: () => {} },
    );

    await expect(
      scrapeStellicCourses(requester, term, {
        batchPauseMs: 0,
        sleep: async () => {},
        log: () => {},
      }),
    ).rejects.toThrow("exceeded failure threshold");
  });
});
