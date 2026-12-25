import { z } from "zod";
import {
  STELLIC_COURSE_PERSONAL_FIELDS,
  STELLIC_ENTRY_PERSONAL_FIELDS,
  STELLIC_SECTION_PERSONAL_FIELDS,
  type StellicCourseEntry,
  type StellicCoursesSnapshot,
  stellicCourseEntrySchema,
  stellicCoursesSchema,
} from "../../schemas/stellic-courses.ts";

export const STELLIC_ORIGIN = "https://academicaudit.andrew.cmu.edu";
export const STELLIC_COURSES_APP_URL = `${STELLIC_ORIGIN}/app/courses`;
export const STELLIC_PROFILE_URL = `${STELLIC_ORIGIN}/planner/getstudentprofile/`;
export const PITTSBURGH_CAMPUS_ID = 1;
export const SEARCH_PAGE_SIZE = 20;

export const DEFAULT_CONCURRENCY = 4;
export const DEFAULT_BATCH_SIZE = 250;
export const DEFAULT_BATCH_PAUSE_MS = 90_000;
export const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 120_000;

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 5;
const MAX_FAILURE_RATE = 0.01;
const XSSI_PREFIX = ")]}'";

export type StellicSemester = 1 | 2 | 3;

export interface StellicTermJoined {
  semester: StellicSemester;
  year: number;
}

export interface StellicStudentProfile {
  planId: string;
  termJoined: StellicTermJoined;
  currentSemester: StellicSemester;
  currentYear: number;
}

export interface StellicTargetTerm {
  semester: StellicSemester;
  physicalYear: number;
  logicalYear: number;
  campusId: number | null;
  planId: string;
}

export interface StellicCredentials {
  cookie: string;
  csrfToken: string;
}

export interface StellicPacingOptions {
  concurrency?: number;
  batchSize?: number;
  batchPauseMs?: number;
  rateLimitCooldownMs?: number;
  requestTimeoutMs?: number;
  maxAttempts?: number;
}

export interface StellicScrapeResult {
  courses: StellicCoursesSnapshot;
  totalCodes: number;
  emptyCodes: string[];
  failedCodes: string[];
}

export class StellicAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StellicAuthError";
  }
}

export class StellicHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | undefined;

  constructor(message: string, status: number, retryAfterMs?: number) {
    super(message);
    this.name = "StellicHttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const semesterSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

const studentProfileResponseSchema = z.looseObject({
  default_plan_id: z.string().min(1),
  term_joined: z.looseObject({
    semester: semesterSchema,
    year: z.number().int().min(1900).max(2200),
  }),
  current_semester: semesterSchema,
  current_year: z.number().int().min(1900).max(2200),
});

const searchCoursesResponseSchema = z.looseObject({
  success: z.literal(true),
  data_list: z.array(z.looseObject({ code: z.string().min(1) })),
  num_matches: z.number().int().nonnegative(),
  last_page: z.boolean().optional(),
});

const courseSectionsResponseSchema = z.looseObject({
  success: z.literal(true),
  data_list: z.array(stellicCourseEntrySchema),
});

export function parseSemester(raw: string): StellicSemester {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "1" || normalized === "fall" || normalized === "f") return 1;
  if (normalized === "2" || normalized === "spring" || normalized === "s") return 2;
  if (normalized === "3" || normalized === "summer" || normalized === "u") return 3;
  throw new Error(`Invalid semester "${raw}". Expected 1/fall, 2/spring, or 3/summer.`);
}

export function formatSemesterName(semester: StellicSemester): string {
  if (semester === 1) return "Fall";
  if (semester === 2) return "Spring";
  return "Summer";
}

/**
 * Fall (1) opens the academic year matching its calendar year; Spring (2) and Summer (3)
 * belong to the academic year that began the prior Fall.
 */
export function academicYearStart(semester: StellicSemester, physicalYear: number): number {
  return semester === 1 ? physicalYear : physicalYear - 1;
}

export function computeLogicalYear(
  termJoined: StellicTermJoined,
  target: { semester: StellicSemester; physicalYear: number },
): number {
  const joinedAy = academicYearStart(termJoined.semester, termJoined.year);
  const targetAy = academicYearStart(target.semester, target.physicalYear);
  return targetAy - joinedAy + 1;
}

export function extractCsrfToken(cookieHeader: string): string {
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith("csrftoken=")) {
      const token = trimmed.slice("csrftoken=".length).trim();
      if (token) return token;
    }
  }
  throw new StellicAuthError("Stellic cookie is missing csrftoken.");
}

export function stripXssi(body: string, operation: string): string {
  if (!body.startsWith(XSSI_PREFIX)) {
    throw new StellicAuthError(
      `Stellic ${operation} did not return XSSI-prefixed JSON (session may have expired).`,
    );
  }
  const newlineIndex = body.indexOf("\n");
  if (newlineIndex === -1) {
    throw new Error(`Stellic ${operation} returned a malformed XSSI response.`);
  }
  return body.slice(newlineIndex + 1);
}

export function parseStellicJson(body: string, operation: string): unknown {
  const jsonText = stripXssi(body, operation);
  try {
    return JSON.parse(jsonText);
  } catch {
    throw new Error(`Stellic ${operation} returned invalid JSON.`);
  }
}

export function parseStudentProfile(input: unknown): StellicStudentProfile {
  const parsed = studentProfileResponseSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error("Stellic getstudentprofile returned an unrecognized payload.");
  }
  return {
    planId: parsed.data.default_plan_id,
    termJoined: {
      semester: parsed.data.term_joined.semester,
      year: parsed.data.term_joined.year,
    },
    currentSemester: parsed.data.current_semester,
    currentYear: parsed.data.current_year,
  };
}

export function searchCoursesUrl(
  term: StellicTargetTerm,
  from: number,
  size = SEARCH_PAGE_SIZE,
): string {
  const offerings: Record<string, unknown> = {
    usems: [
      {
        semester: term.semester,
        physical_year: term.physicalYear,
        logical_year: term.logicalYear,
      },
    ],
    operator: "OR",
  };
  if (term.campusId !== null) {
    offerings["campus_id"] = term.campusId;
  }

  const params = new URLSearchParams({
    mode: "search",
    plan_id: term.planId,
    from: String(from),
    size: String(size),
    offerings: JSON.stringify(offerings),
  });
  return `${STELLIC_ORIGIN}/planner/searchcourses/?${params.toString()}`;
}

export function courseSectionsUrl(term: StellicTargetTerm, courseCode: string): string {
  const params = new URLSearchParams({
    course_code: courseCode,
    physical_year: String(term.physicalYear),
    plan_id: term.planId,
    sem_id: String(term.semester),
    year: String(term.logicalYear),
  });
  if (term.campusId !== null) {
    params.set("campus_id", String(term.campusId));
  }
  return `${STELLIC_ORIGIN}/planner/getcoursesections/?${params.toString()}`;
}

export function parseRetryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1_000;
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isNaN(timestamp)) {
    return Math.max(0, timestamp - now);
  }
  return undefined;
}

function monthMatchesSemester(month: number, semester: StellicSemester): boolean {
  if (semester === 1) return month >= 8 && month <= 12;
  if (semester === 2) return month >= 1 && month <= 5;
  return month >= 5 && month <= 8;
}

/**
 * Ensures returned sections belong to the requested term when Stellic provides start_date.
 * Guards against Stellic serving a stale plan term under a different requested semester.
 */
export function assertSectionsMatchTerm(
  courseCode: string,
  entries: readonly StellicCourseEntry[],
  target: { semester: StellicSemester; physicalYear: number },
): void {
  for (const entry of entries) {
    for (const group of entry.section_groups) {
      for (const section of group.sections) {
        const startDate = section.start_date?.trim();
        if (!startDate) continue;
        const match = /^(\d{4})-(\d{2})-\d{2}/.exec(startDate);
        if (!match) continue;
        const actualYear = Number(match[1]);
        const actualMonth = Number(match[2]);
        if (
          actualYear !== target.physicalYear ||
          !monthMatchesSemester(actualMonth, target.semester)
        ) {
          throw new Error(
            `Stellic returned section start_date ${startDate} for ${courseCode}, which does not match ${formatSemesterName(target.semester)} ${target.physicalYear}.`,
          );
        }
      }
    }
  }
}

function omitKeys<T extends Record<string, unknown>>(
  source: T,
  keys: readonly string[],
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...source };
  for (const key of keys) {
    delete copy[key];
  }
  return copy;
}

export function sanitizeCourseEntries(
  entries: readonly StellicCourseEntry[],
): StellicCourseEntry[] {
  return entries.map((entry) => {
    const cleanEntry = omitKeys(entry, STELLIC_ENTRY_PERSONAL_FIELDS);
    const cleanCourse = omitKeys(entry.course, STELLIC_COURSE_PERSONAL_FIELDS);
    const cleanGroups = entry.section_groups.map((group) => ({
      ...group,
      sections: group.sections.map((section) => omitKeys(section, STELLIC_SECTION_PERSONAL_FIELDS)),
    }));
    return {
      ...cleanEntry,
      course: cleanCourse,
      section_groups: cleanGroups,
    } as StellicCourseEntry;
  });
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type SleepFn = (ms: number) => Promise<void>;

export interface StellicRequester {
  getJson: (url: string, operation: string) => Promise<unknown>;
  postFormJson: (url: string, operation: string, body?: string) => Promise<unknown>;
  getConcurrency: () => number;
}

const defaultSleep: SleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createStellicRequester(
  credentials: StellicCredentials,
  options: {
    concurrency?: number;
    rateLimitCooldownMs?: number;
    requestTimeoutMs?: number;
    maxAttempts?: number;
    fetchImpl?: FetchLike;
    sleep?: SleepFn;
    now?: () => number;
    log?: (message: string) => void;
  } = {},
): StellicRequester {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const log = options.log ?? console.warn;
  const rateLimitCooldownMs = options.rateLimitCooldownMs ?? DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;

  let activeConcurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
  let cooldownUntil = 0;

  async function waitForCooldown() {
    while (true) {
      const remaining = cooldownUntil - now();
      if (remaining <= 0) return;
      await sleep(remaining);
    }
  }

  async function requestJson(
    method: "GET" | "POST",
    url: string,
    operation: string,
    body?: string,
  ): Promise<unknown> {
    let attempt = 0;
    while (true) {
      await waitForCooldown();
      attempt += 1;
      try {
        const headers: Record<string, string> = {
          Cookie: credentials.cookie,
          "X-CSRFToken": credentials.csrfToken,
          "X-Requested-With": "XMLHttpRequest",
          Referer: method === "POST" ? `${STELLIC_ORIGIN}/app/home` : STELLIC_COURSES_APP_URL,
        };
        if (method === "POST") {
          headers["Content-Type"] = "application/x-www-form-urlencoded";
          headers["Origin"] = STELLIC_ORIGIN;
        }

        const response = await fetchImpl(url, {
          method,
          headers,
          body: method === "POST" ? (body ?? "") : undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(requestTimeoutMs),
        });

        if (response.status >= 300 && response.status < 400) {
          await response.body?.cancel();
          throw new StellicAuthError(
            `Stellic ${operation} redirected (HTTP ${response.status}); session expired.`,
          );
        }
        if (response.status === 401 || response.status === 403) {
          await response.body?.cancel();
          throw new StellicAuthError(
            `Stellic ${operation} rejected authentication (HTTP ${response.status}).`,
          );
        }
        if (response.status === 429) {
          const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"), now());
          await response.body?.cancel();
          const waitMs = Math.max(retryAfterMs ?? rateLimitCooldownMs, 1_000);
          cooldownUntil = Math.max(cooldownUntil, now() + waitMs);
          if (activeConcurrency > 1) {
            activeConcurrency = Math.max(1, Math.floor(activeConcurrency / 2));
          }
          log(
            `[stellic] HTTP 429 on ${operation}; pausing all workers for ${Math.ceil(waitMs / 1_000)}s and lowering concurrency to ${activeConcurrency}.`,
          );
          if (attempt >= maxAttempts) {
            throw new StellicHttpError(
              `Stellic ${operation} rate-limited after ${attempt} attempts (HTTP 429).`,
              429,
              retryAfterMs,
            );
          }
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          const error = new StellicHttpError(
            `Stellic ${operation} failed with HTTP ${response.status}.`,
            response.status,
          );
          if (response.status >= 400 && response.status < 500) {
            throw error;
          }
          throw error;
        }

        const text = await response.text();
        return parseStellicJson(text, operation);
      } catch (error) {
        if (error instanceof StellicAuthError) throw error;
        if (
          error instanceof StellicHttpError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429
        ) {
          throw error;
        }
        if (attempt >= maxAttempts) throw error;
        const backoffMs = Math.min(5_000, 400 * 2 ** (attempt - 1));
        await sleep(backoffMs);
      }
    }
  }

  return {
    getJson: (url, operation) => requestJson("GET", url, operation),
    postFormJson: (url, operation, body) => requestJson("POST", url, operation, body),
    getConcurrency: () => activeConcurrency,
  };
}

export async function fetchStudentProfile(
  requester: StellicRequester,
): Promise<StellicStudentProfile> {
  const payload = await requester.postFormJson(STELLIC_PROFILE_URL, "getstudentprofile", "");
  return parseStudentProfile(payload);
}

/**
 * Runs `worker` over `items` while respecting dynamic concurrency (for example when HTTP 429
 * lowers `getConcurrency()`). Aborts launching new work immediately if `worker` throws a
 * `StellicAuthError`.
 */
export async function runDynamicPool<T>(
  items: readonly T[],
  getConcurrency: () => number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;

  let nextIndex = 0;
  let inFlight = 0;
  let fatalError: unknown = null;

  await new Promise<void>((resolve, reject) => {
    const pump = () => {
      if (fatalError !== null) {
        if (inFlight === 0) reject(fatalError);
        return;
      }
      if (nextIndex >= items.length) {
        if (inFlight === 0) resolve();
        return;
      }
      const limit = Math.max(1, getConcurrency());
      while (inFlight < limit && nextIndex < items.length && fatalError === null) {
        const item = items[nextIndex]!;
        nextIndex += 1;
        inFlight += 1;
        worker(item)
          .catch((error) => {
            if (fatalError === null) fatalError = error;
          })
          .finally(() => {
            inFlight -= 1;
            pump();
          });
      }
    };
    pump();
  });
}

export async function fetchTermCourseCodes(
  requester: StellicRequester,
  term: StellicTargetTerm,
): Promise<string[]> {
  const parsePage = (raw: unknown, offset: number) => {
    const parsed = searchCoursesResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Stellic searchcourses page from=${offset} returned an invalid payload.`);
    }
    return parsed.data;
  };

  const firstPage = parsePage(
    await requester.getJson(searchCoursesUrl(term, 0), "searchcourses page from=0"),
    0,
  );

  const pageMap = new Map<number, string[]>();
  pageMap.set(
    0,
    firstPage.data_list.map((item) => item.code),
  );

  let reachedLast = firstPage.last_page === true || firstPage.data_list.length === 0;
  let nextOffset = SEARCH_PAGE_SIZE;

  if (!reachedLast && firstPage.num_matches > SEARCH_PAGE_SIZE) {
    const offsets: number[] = [];
    for (
      let offset = SEARCH_PAGE_SIZE;
      offset < firstPage.num_matches;
      offset += SEARCH_PAGE_SIZE
    ) {
      offsets.push(offset);
    }
    nextOffset = (offsets[offsets.length - 1] ?? 0) + SEARCH_PAGE_SIZE;

    await runDynamicPool(offsets, requester.getConcurrency, async (offset) => {
      const page = parsePage(
        await requester.getJson(
          searchCoursesUrl(term, offset),
          `searchcourses page from=${offset}`,
        ),
        offset,
      );
      pageMap.set(
        offset,
        page.data_list.map((item) => item.code),
      );
      if (
        offset === offsets[offsets.length - 1] &&
        (page.last_page === true || page.data_list.length === 0)
      ) {
        reachedLast = true;
      }
    });
  }

  // Follow any trailing pages if num_matches grew during pagination.
  while (!reachedLast) {
    const page = parsePage(
      await requester.getJson(
        searchCoursesUrl(term, nextOffset),
        `searchcourses page from=${nextOffset}`,
      ),
      nextOffset,
    );
    pageMap.set(
      nextOffset,
      page.data_list.map((item) => item.code),
    );
    if (page.last_page === true || page.data_list.length === 0) {
      reachedLast = true;
    } else {
      nextOffset += SEARCH_PAGE_SIZE;
    }
  }

  const orderedOffsets = [...pageMap.keys()].sort((a, b) => a - b);
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const offset of orderedOffsets) {
    for (const code of pageMap.get(offset) ?? []) {
      if (!seen.has(code)) {
        seen.add(code);
        codes.push(code);
      }
    }
  }
  return codes;
}

export async function fetchCourseSections(
  requester: StellicRequester,
  term: StellicTargetTerm,
  courseCode: string,
): Promise<StellicCourseEntry[]> {
  const payload = await requester.getJson(
    courseSectionsUrl(term, courseCode),
    `getcoursesections ${courseCode}`,
  );
  const parsed = courseSectionsResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Stellic getcoursesections for ${courseCode} returned an invalid payload.`);
  }
  assertSectionsMatchTerm(courseCode, parsed.data.data_list, term);
  return sanitizeCourseEntries(parsed.data.data_list);
}

export async function scrapeStellicCourses(
  requester: StellicRequester,
  term: StellicTargetTerm,
  options: {
    batchSize?: number;
    batchPauseMs?: number;
    limit?: number;
    sleep?: SleepFn;
    log?: (message: string) => void;
  } = {},
): Promise<StellicScrapeResult> {
  const batchSize = Math.max(1, options.batchSize ?? DEFAULT_BATCH_SIZE);
  const batchPauseMs = Math.max(0, options.batchPauseMs ?? DEFAULT_BATCH_PAUSE_MS);
  const sleep = options.sleep ?? defaultSleep;
  const log = options.log ?? console.log;

  const discovered = await fetchTermCourseCodes(requester, term);
  const codes = options.limit !== undefined ? discovered.slice(0, options.limit) : discovered;
  if (codes.length === 0) {
    throw new Error(
      `Stellic searchcourses returned no courses for ${formatSemesterName(term.semester)} ${term.physicalYear}.`,
    );
  }

  const totalBatches = Math.ceil(codes.length / batchSize);
  log(
    `[stellic] Discovered ${discovered.length} courses for ${formatSemesterName(term.semester)} ${term.physicalYear}${options.limit !== undefined ? ` (scraping first ${codes.length})` : ""} across ${totalBatches} batch(es).`,
  );

  if (totalBatches > 1 && batchPauseMs > 0) {
    log(
      `[stellic] Pausing ${Math.ceil(batchPauseMs / 1_000)}s after course discovery before batch 1/${totalBatches}.`,
    );
    await sleep(batchPauseMs);
  }

  const courses: Record<string, StellicCourseEntry[]> = {};
  const emptyCodes: string[] = [];
  const failedCodes: string[] = [];
  let completed = 0;

  for (let batchIndex = 0; batchIndex < totalBatches; batchIndex += 1) {
    const start = batchIndex * batchSize;
    const batch = codes.slice(start, start + batchSize);

    await runDynamicPool(batch, requester.getConcurrency, async (code) => {
      try {
        const entries = await fetchCourseSections(requester, term, code);
        if (entries.length === 0) {
          emptyCodes.push(code);
        } else {
          courses[code] = entries;
        }
      } catch (error) {
        if (error instanceof StellicAuthError) throw error;
        failedCodes.push(code);
        const reason = error instanceof Error ? error.message : String(error);
        log(`[stellic] Failed ${code}: ${reason}`);
      } finally {
        completed += 1;
      }
    });

    log(
      `[stellic] Batch ${batchIndex + 1}/${totalBatches} done: ${completed}/${codes.length} processed (${Object.keys(courses).length} with sections, ${emptyCodes.length} empty, ${failedCodes.length} failed).`,
    );

    if (batchIndex + 1 < totalBatches && batchPauseMs > 0) {
      log(
        `[stellic] Pausing ${Math.ceil(batchPauseMs / 1_000)}s before batch ${batchIndex + 2}/${totalBatches}.`,
      );
      await sleep(batchPauseMs);
    }
  }

  const maxFailures = Math.floor(codes.length * MAX_FAILURE_RATE);
  if (failedCodes.length > maxFailures) {
    throw new Error(
      `Stellic scrape exceeded failure threshold: ${failedCodes.length}/${codes.length} courses failed (allowed ${maxFailures}).`,
    );
  }

  const validated = stellicCoursesSchema.parse(courses);
  return {
    courses: validated,
    totalCodes: codes.length,
    emptyCodes: emptyCodes.sort(),
    failedCodes: failedCodes.sort(),
  };
}
