import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { BrowserContext } from "playwright";
import {
  STELLIC_COURSES_KEY,
  type StellicCoursesSnapshot,
  stellicCoursesSchema,
} from "../../schemas/stellic-courses.ts";
import { stringifyOrderedJson } from "../../utils/json.ts";
import { createS3Client, type JsonStore, readS3Env, writeJsonVerified } from "../../utils/s3.ts";
import { postSlackFailure, postSlackWarning } from "../../utils/slack.ts";
import { type Credentials, withCmuBrowser } from "../cmu/browser.ts";
import {
  computeLogicalYear,
  createStellicRequester,
  DEFAULT_BATCH_PAUSE_MS,
  DEFAULT_BATCH_SIZE,
  DEFAULT_CONCURRENCY,
  formatSemesterName,
  parseSemester,
  PITTSBURGH_CAMPUS_ID,
  scrapeStellicCourses,
  type StellicSemester,
  type StellicTargetTerm,
} from "./client.ts";
import {
  readStellicSession,
  readStellicSessionFromCookieFile,
  STELLIC_BROWSER_USER_AGENT,
  type StellicSession,
} from "./session.ts";

export const STELLIC_JOB = "@cmumaps/stellic";
const DEFAULT_LOCAL_PROFILE_DIR = ".cmumaps/personal-profile";

export interface StellicCliOptions {
  semester?: StellicSemester;
  physicalYear?: number;
  campusId: number | null;
  concurrency: number;
  batchSize: number;
  batchPauseMs: number;
  outPath?: string;
  limit?: number;
  cookieFile?: string;
  headed: boolean;
}

function parsePositiveInt(raw: string, flag: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Invalid value "${raw}" for ${flag}. Expected a positive integer.`);
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Invalid value "${raw}" for ${flag}. Expected a positive integer.`);
  }
  return value;
}

function parseNonNegativeInt(raw: string, flag: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Invalid value "${raw}" for ${flag}. Expected a non-negative integer.`);
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid value "${raw}" for ${flag}. Expected a non-negative integer.`);
  }
  return value;
}

function parseCampusId(raw: string): number | null {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "all") return null;
  return parsePositiveInt(raw, "--campus");
}

export function parseStellicCliArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = {},
): StellicCliOptions {
  let semester = env["STELLIC_SEMESTER"] ? parseSemester(env["STELLIC_SEMESTER"]) : undefined;
  let physicalYear = env["STELLIC_YEAR"]
    ? parsePositiveInt(env["STELLIC_YEAR"], "STELLIC_YEAR")
    : undefined;
  let campusId: number | null = env["STELLIC_CAMPUS_ID"]
    ? parseCampusId(env["STELLIC_CAMPUS_ID"])
    : PITTSBURGH_CAMPUS_ID;
  let concurrency = env["STELLIC_CONCURRENCY"]
    ? parsePositiveInt(env["STELLIC_CONCURRENCY"], "STELLIC_CONCURRENCY")
    : DEFAULT_CONCURRENCY;
  let batchSize = env["STELLIC_BATCH_SIZE"]
    ? parsePositiveInt(env["STELLIC_BATCH_SIZE"], "STELLIC_BATCH_SIZE")
    : DEFAULT_BATCH_SIZE;
  let batchPauseMs = env["STELLIC_BATCH_PAUSE_MS"]
    ? parseNonNegativeInt(env["STELLIC_BATCH_PAUSE_MS"], "STELLIC_BATCH_PAUSE_MS")
    : DEFAULT_BATCH_PAUSE_MS;
  let outPath: string | undefined;
  let limit: number | undefined;
  let cookieFile = env["STELLIC_COOKIE_FILE"]?.trim() || undefined;
  let headed = env["HEADED"] === "1" || env["HEADED"] === "true";

  const nextValue = (index: number, flag: string): string => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--semester") {
      semester = parseSemester(nextValue(i, arg));
      i += 1;
    } else if (arg === "--year") {
      physicalYear = parsePositiveInt(nextValue(i, arg), arg);
      i += 1;
    } else if (arg === "--campus") {
      campusId = parseCampusId(nextValue(i, arg));
      i += 1;
    } else if (arg === "--concurrency") {
      concurrency = parsePositiveInt(nextValue(i, arg), arg);
      i += 1;
    } else if (arg === "--batch-size") {
      batchSize = parsePositiveInt(nextValue(i, arg), arg);
      i += 1;
    } else if (arg === "--batch-pause-ms") {
      batchPauseMs = parseNonNegativeInt(nextValue(i, arg), arg);
      i += 1;
    } else if (arg === "--out") {
      outPath = nextValue(i, arg);
      i += 1;
    } else if (arg === "--limit") {
      limit = parsePositiveInt(nextValue(i, arg), arg);
      i += 1;
    } else if (arg === "--cookie-file") {
      cookieFile = nextValue(i, arg);
      i += 1;
    } else if (arg === "--headed") {
      headed = true;
    } else {
      throw new Error(`Unknown Stellic CLI argument: ${arg}`);
    }
  }

  if (limit !== undefined && !outPath) {
    throw new Error("--limit requires --out so partial scrapes cannot overwrite S3.");
  }

  return {
    semester,
    physicalYear,
    campusId,
    concurrency,
    batchSize,
    batchPauseMs,
    outPath,
    limit,
    cookieFile,
    headed,
  };
}

export async function publishStellicCourses(
  courses: StellicCoursesSnapshot,
  store: JsonStore,
): Promise<number> {
  const validated = stellicCoursesSchema.parse(courses);
  await writeJsonVerified(store, STELLIC_COURSES_KEY, validated, stellicCoursesSchema);
  return Object.keys(validated).length;
}

export function resolveTargetTerm(
  session: StellicSession,
  options: Pick<StellicCliOptions, "semester" | "physicalYear" | "campusId">,
): StellicTargetTerm {
  const semester = options.semester ?? session.profile.currentSemester;
  const physicalYear = options.physicalYear ?? session.profile.currentYear;
  const logicalYear = computeLogicalYear(session.profile.termJoined, { semester, physicalYear });
  return {
    semester,
    physicalYear,
    logicalYear,
    campusId: options.campusId,
    planId: session.profile.planId,
  };
}

export async function runStellicWithSession(
  session: StellicSession,
  target: { store: JsonStore } | { outPath: string },
  options: Omit<StellicCliOptions, "outPath" | "cookieFile" | "headed">,
  deps: {
    warn?: (message: string) => Promise<void>;
    fetchImpl?: Parameters<typeof createStellicRequester>[1] extends infer O
      ? O extends { fetchImpl?: infer F }
        ? F
        : never
      : never;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<{ courseCount: number; failedCodes: string[]; emptyCodes: string[] }> {
  const term = resolveTargetTerm(session, options);
  console.log(
    `[stellic] Target term: ${formatSemesterName(term.semester)} ${term.physicalYear} (logical_year=${term.logicalYear}, campus=${term.campusId ?? "all"}).`,
  );

  const requester = createStellicRequester(session.credentials, {
    concurrency: options.concurrency,
    fetchImpl: deps.fetchImpl,
    sleep: deps.sleep,
  });

  const result = await scrapeStellicCourses(requester, term, {
    batchSize: options.batchSize,
    batchPauseMs: options.batchPauseMs,
    limit: options.limit,
    sleep: deps.sleep,
  });

  if (result.failedCodes.length > 0) {
    const shown = result.failedCodes.slice(0, 50).join(", ");
    const suffix =
      result.failedCodes.length > 50 ? ` (+${result.failedCodes.length - 50} more)` : "";
    const warning = `${result.failedCodes.length}/${result.totalCodes} Stellic courses failed after retries and were skipped: ${shown}${suffix}.`;
    console.warn(warning);
    const warn = deps.warn ?? ((message) => postSlackWarning(STELLIC_JOB, message));
    try {
      await warn(warning);
    } catch {
      console.error("Could not send the Stellic partial-failure warning.");
    }
  }

  let courseCount: number;
  if ("outPath" in target) {
    const validated = stellicCoursesSchema.parse(result.courses);
    await mkdir(dirname(target.outPath), { recursive: true });
    await writeFile(
      target.outPath,
      stringifyOrderedJson(validated, { schema: stellicCoursesSchema }),
      "utf8",
    );
    courseCount = Object.keys(validated).length;
    console.log(`Wrote ${courseCount} Stellic courses to ${target.outPath}.`);
  } else {
    courseCount = await publishStellicCourses(result.courses, target.store);
    console.log(`Published ${courseCount} Stellic courses to S3 (${STELLIC_COURSES_KEY}).`);
  }

  return {
    courseCount,
    failedCodes: result.failedCodes,
    emptyCodes: result.emptyCodes,
  };
}

export async function runStellic(
  context: BrowserContext,
  credentials: Credentials | undefined,
  store: JsonStore,
  options: Partial<Omit<StellicCliOptions, "outPath" | "cookieFile" | "headed">> = {},
) {
  const session = await readStellicSession(context, credentials);
  return runStellicWithSession(
    session,
    { store },
    {
      semester: options.semester,
      physicalYear: options.physicalYear,
      campusId: options.campusId ?? PITTSBURGH_CAMPUS_ID,
      concurrency: options.concurrency ?? DEFAULT_CONCURRENCY,
      batchSize: options.batchSize ?? DEFAULT_BATCH_SIZE,
      batchPauseMs: options.batchPauseMs ?? DEFAULT_BATCH_PAUSE_MS,
      limit: options.limit,
    },
  );
}

async function acquireSession(options: StellicCliOptions): Promise<StellicSession> {
  if (options.cookieFile) {
    console.log(`[stellic] Authenticating with cookie file ${options.cookieFile}.`);
    return readStellicSessionFromCookieFile(options.cookieFile);
  }

  const {
    PROFILE_DIR: envProfile,
    ANDREW_ID: username,
    ANDREW_PASSWORD: password,
    RAILWAY_ENVIRONMENT_ID: railwayEnv,
  } = Bun.env;

  const profile = envProfile?.trim() || (railwayEnv ? undefined : DEFAULT_LOCAL_PROFILE_DIR);
  if (!profile) {
    throw new Error("The Stellic scraper requires PROFILE_DIR.");
  }

  const credentials = username && password ? { username, password } : undefined;
  const interactive = !railwayEnv && (options.headed || !credentials);
  const headless = !interactive;

  // Close Chromium right after extracting cookies + profile so the long HTTP loop runs in Bun alone.
  return withCmuBrowser(
    profile,
    (context) => readStellicSession(context, credentials, { interactive }),
    { headless, userAgent: STELLIC_BROWSER_USER_AGENT },
  );
}

async function main() {
  const options = parseStellicCliArgs(Bun.argv.slice(2), Bun.env);
  const target = options.outPath
    ? { outPath: options.outPath }
    : { store: createS3Client(readS3Env()) };
  const session = await acquireSession(options);
  await runStellicWithSession(session, target, options);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Stellic scraper failed.");
    await postSlackFailure(STELLIC_JOB, 1, error);
    process.exitCode = 1;
  }
}
