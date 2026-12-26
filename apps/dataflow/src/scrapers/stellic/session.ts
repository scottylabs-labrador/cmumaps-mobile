import { readFile } from "node:fs/promises";
import type { BrowserContext } from "playwright";
import { type Credentials, submitCredentials, waitForSignIn } from "../cmu/browser.ts";
import {
  createStellicRequester,
  extractCsrfToken,
  fetchStudentProfile,
  STELLIC_COURSES_APP_URL,
  STELLIC_ORIGIN,
  type StellicCredentials,
  type StellicStudentProfile,
} from "./client.ts";

const navigateTimeoutMs = 30_000;
const interactiveSignInTimeoutMs = 180_000;

/** Standard Chrome User-Agent without "HeadlessChrome" (which Stellic's nginx blocks with HTTP 403). */
export const STELLIC_BROWSER_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";

export interface StellicSession {
  credentials: StellicCredentials;
  profile: StellicStudentProfile;
}

export async function extractStellicCredentials(
  context: BrowserContext,
): Promise<StellicCredentials | undefined> {
  const cookies = await context.cookies([STELLIC_ORIGIN]);
  const hasSession = cookies.some(({ name, value }) => name === "sessionid" && value.length > 0);
  const csrf = cookies.find(({ name, value }) => name === "csrftoken" && value.length > 0);
  if (!hasSession || !csrf) return undefined;
  return {
    cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; "),
    csrfToken: csrf.value,
  };
}

async function verifySession(credentials: StellicCredentials): Promise<StellicSession | undefined> {
  try {
    const requester = createStellicRequester(credentials, { maxAttempts: 2 });
    const profile = await fetchStudentProfile(requester);
    return { credentials, profile };
  } catch {
    return undefined;
  }
}

/**
 * Signs in to Stellic inside an existing CMU Chromium context (reusing saved cookies or
 * login.cmu.edu SSO when available) and returns the extracted Cookie header, CSRF token,
 * and student profile.
 */
export async function readStellicSession(
  context: BrowserContext,
  credentials?: Credentials,
  options: { interactive?: boolean } = {},
): Promise<StellicSession> {
  const existingCookies = await extractStellicCredentials(context);
  if (existingCookies) {
    const verified = await verifySession(existingCookies);
    if (verified) {
      console.log("Reusing the saved Stellic session. No Duo sign-in needed.");
      return verified;
    }
  }

  const page = await context.newPage();
  try {
    let response: Awaited<ReturnType<typeof page.goto>>;
    try {
      response = await page.goto(STELLIC_COURSES_APP_URL, {
        waitUntil: "domcontentloaded",
        timeout: navigateTimeoutMs,
      });
    } catch {
      throw new Error("Could not open CMU sign-in from Stellic.");
    }
    if (response && response.status() >= 400) {
      throw new Error(`Stellic returned HTTP ${response.status()} before sign-in.`);
    }

    if (credentials || !options.interactive) {
      await submitCredentials(page, credentials);
    } else {
      console.log(
        "Waiting for interactive CMU sign-in in Chromium (up to 3 minutes). Complete login and Duo in the browser window.",
      );
    }

    let confirmed: StellicSession | undefined;
    await waitForSignIn(
      page,
      async () => {
        const extracted = await extractStellicCredentials(context);
        if (!extracted) return false;
        const verified = await verifySession(extracted);
        if (!verified) return false;
        confirmed = verified;
        return true;
      },
      {
        appOrigin: STELLIC_ORIGIN,
        label: "Stellic",
        signInTimeoutMs: options.interactive ? interactiveSignInTimeoutMs : undefined,
      },
    );

    if (!confirmed) {
      throw new Error("Stellic sign-in completed without a verified session.");
    }
    return confirmed;
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Loads a Stellic Cookie header from a private local file (never CLI arguments or git)
 * and verifies it against getstudentprofile.
 */
export async function readStellicSessionFromCookieFile(
  cookieFilePath: string,
): Promise<StellicSession> {
  const cookie = (await readFile(cookieFilePath, "utf8")).trim();
  if (!cookie) {
    throw new Error(`Stellic cookie file is empty: ${cookieFilePath}`);
  }
  const csrfToken = extractCsrfToken(cookie);
  const credentials: StellicCredentials = { cookie, csrfToken };
  const requester = createStellicRequester(credentials, { maxAttempts: 2 });
  const profile = await fetchStudentProfile(requester);
  return { credentials, profile };
}
