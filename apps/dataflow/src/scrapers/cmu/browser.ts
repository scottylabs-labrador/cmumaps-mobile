import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { type BrowserContext, chromium, type Locator, type Page } from "playwright";

export const CMU_LOGIN_ORIGIN = "https://login.cmu.edu";

const signInTimeout = 30_000;
const duoTimeout = 180_000;
const trustBrowserTimeout = 60_000;

export interface Credentials {
  username: string;
  password: string;
}

export async function readJson(page: Page, url: string, operation: string): Promise<unknown> {
  try {
    return await page.evaluate(async (target): Promise<unknown> => {
      const response = await fetch(target, {
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error();
      return response.json();
    }, url);
  } catch {
    throw new Error(`${operation} request failed.`);
  }
}

function isDuoUrl(url: string) {
  const { protocol, hostname } = new URL(url);
  return (
    protocol === "https:" &&
    (hostname === "duosecurity.com" || hostname.endsWith(".duosecurity.com"))
  );
}

export interface SignInFrame {
  url(): string;
  getByRole(
    role: "button",
    options: { name: string; exact: true },
  ): Pick<Locator, "isVisible" | "click">;
  locator(selector: string): Pick<Locator, "isVisible" | "click"> & {
    first(): Pick<Locator, "isVisible">;
  };
}

export interface SignInPage extends SignInFrame {
  isClosed(): boolean;
  frames(): SignInFrame[];
}

async function duoRequired(page: SignInPage) {
  return (
    page.frames().some((frame) => isDuoUrl(frame.url())) ||
    (await page.locator("#duo_iframe, #trust-browser-button").first().isVisible())
  );
}

export interface LoginPage extends SignInPage {
  url(): string;
}

const loginSettleTimeout = 15_000;

/**
 * Waits for a redirected CMU login page to show its form or a Duo prompt, or to leave
 * login.cmu.edu. A page that is still rendering would otherwise look like a failed form.
 */
export async function settleLoginPage(page: LoginPage) {
  const deadline = Date.now() + loginSettleTimeout;
  while (Date.now() < deadline) {
    if (new URL(page.url()).origin !== CMU_LOGIN_ORIGIN) return;
    if (await duoRequired(page)) return;
    if (await page.locator("#username").isVisible()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
  }
}

/** Describes the login page without query strings or field values, which can hold tokens or secrets. */
export async function describeLoginPage(page: LoginPage) {
  const { origin, pathname } = new URL(page.url());
  const shown = (selector: string) =>
    page
      .locator(selector)
      .first()
      .isVisible()
      .catch(() => false);
  const visible = [
    await shown("#username"),
    await shown("#passwordinput"),
    await shown(".loginbutton"),
  ];
  return `page ${origin}${pathname}; username, password, and login button visible: ${visible.join(", ")}`;
}

export async function submitCredentials(page: Page, credentials: Credentials | undefined) {
  await settleLoginPage(page);
  if (await duoRequired(page)) return;
  if (new URL(page.url()).origin !== CMU_LOGIN_ORIGIN) return;
  if (!credentials) throw new Error("CMU sign-in required. Set ANDREW_ID and ANDREW_PASSWORD.");
  try {
    const username = page.locator("#username");
    const password = page.locator("#passwordinput");
    for (const [field, value] of [
      [username, credentials.username],
      [password, credentials.password],
    ] as const) {
      await field.fill(value, { timeout: 10_000 });
    }
    await page.locator(".loginbutton").click({ timeout: 10_000, noWaitAfter: true });
  } catch {
    throw new Error(`Could not submit the CMU sign-in form (${await describeLoginPage(page)}).`);
  }
}

export interface SignInOptions {
  /** Origin the browser returns to once sign-in is complete. */
  appOrigin: string;
  /** Names the service in log and error messages. */
  label: string;
  /** Override how long to wait before Duo appears (useful for interactive local login). */
  signInTimeoutMs?: number;
}

export async function waitForSignIn(
  page: SignInPage,
  checkSession: () => Promise<boolean>,
  { appOrigin, label, signInTimeoutMs = signInTimeout }: SignInOptions,
) {
  let deadline = Date.now() + signInTimeoutMs;
  let waitingForDuo = false;
  let checkedTrustBrowser = false;
  let clickedTrustBrowser = false;
  while (!page.isClosed() && Date.now() < deadline) {
    const url = page.url();
    if (new URL(url).origin === appOrigin && (await checkSession())) {
      if (waitingForDuo) {
        console.log(
          clickedTrustBrowser
            ? `${label} session confirmed after Duo device confirmation.`
            : `${label} session confirmed after Duo. No device confirmation button was observed.`,
        );
      }
      return;
    }
    if (!waitingForDuo && (await duoRequired(page))) {
      waitingForDuo = true;
      deadline = Date.now() + duoTimeout;
      console.log("Detected Duo. Waiting up to 3 minutes for sign-in to continue.");
    }
    if (waitingForDuo && !clickedTrustBrowser) {
      for (const frame of page.frames()) {
        const frameUrl = frame.url();
        if (!isDuoUrl(frameUrl) && new URL(frameUrl).origin !== CMU_LOGIN_ORIGIN) continue;
        if (!checkedTrustBrowser) {
          console.log("Checking for Duo's device confirmation button.");
          checkedTrustBrowser = true;
        }
        const legacyPrompt = frame.locator("#trust-browser-button");
        const trustBrowser = (await legacyPrompt.isVisible())
          ? legacyPrompt
          : frame.getByRole("button", { name: "Yes, this is my device", exact: true });
        if (!(await trustBrowser.isVisible())) continue;
        console.log("Found Duo's device confirmation button.");
        try {
          await trustBrowser.click({ timeout: 5_000, noWaitAfter: true });
        } catch {
          throw new Error("Could not confirm Duo's trust-browser prompt. Snapshot not published.");
        }
        clickedTrustBrowser = true;
        deadline = Date.now() + trustBrowserTimeout;
        console.log(`Confirmed Duo's trust-browser prompt. Waiting for the ${label} session.`);
        break;
      }
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
  }
  if (waitingForDuo && !clickedTrustBrowser && !page.isClosed()) {
    throw new Error(
      `Duo sign-in timed out before the ${label} session was confirmed. Snapshot not published.`,
    );
  }
  if (clickedTrustBrowser) {
    throw new Error(
      `${label} sign-in did not complete after the Duo trust prompt. Snapshot not published.`,
    );
  }
  if (!page.isClosed()) {
    try {
      const { origin, pathname } = new URL(page.url());
      console.error(`${label} sign-in timed out on ${origin}${pathname}.`);
    } catch {
      // Ignore unparseable URLs such as about:blank.
    }
  }
  throw new Error(`${label} sign-in did not complete. Snapshot not published.`);
}

export interface BrowserOptions {
  headless?: boolean;
  userAgent?: string;
}

/**
 * Launches a persistent Chromium context at `profile` and closes it when `run` finishes.
 * Multiple CMU scrapers can run inside `run` to reuse one `login.cmu.edu` session.
 */
export async function withCmuBrowser<T>(
  profile: string,
  run: (context: BrowserContext) => Promise<T>,
  options: BrowserOptions = {},
): Promise<T> {
  await mkdir(profile, { recursive: true, mode: 0o700 });
  const profileExists = await stat(join(profile, "Default")).then(
    (entry) => entry.isDirectory(),
    () => false,
  );
  console.log(`CMU Chromium profile on disk: ${profileExists ? "existing" : "new"}.`);
  let context: BrowserContext;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: options.headless ?? true,
      userAgent: options.userAgent,
      timeout: 25_000,
    });
  } catch {
    throw new Error(
      "Could not start Chromium. Check that it is installed and the profile is not in use.",
    );
  }
  try {
    return await run(context);
  } finally {
    await context.close();
  }
}
