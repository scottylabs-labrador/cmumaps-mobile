import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type BrowserContext, type Locator, type Page } from "playwright";
import { z } from "zod";
import { parseInventory } from "./inventory.ts";

const base = "https://25live.collegenet.com/25live/data/cmu/run";
const loginStatus = `${base}/login.json?caller=AuthDao.getLogin`;
const signInUrl = `${base}/login.shibboleth`;
const spacesPath = "spaces.json?scope=extended&include=layouts+features+categories+text+attributes";
const cmuOrigin = "https://login.cmu.edu";
const appOrigin = new URL(base).origin;
const requestPageUrl = `${appOrigin}/cmumaps-25live-request`;
const signInTimeout = 30_000;
const duoTimeout = 180_000;
const trustBrowserTimeout = 60_000;
const statusSchema = z.union([
  z.object({ login_response: z.object({ login: z.object({ success: z.literal("T") }) }) }),
  z.object({ login_remote: z.object({ login: z.object({ login_url: z.literal(signInUrl) }) }) }),
]);

export interface Credentials {
  username: string;
  password: string;
}

async function openRequestPage(context: BrowserContext) {
  // Give Chromium a same-origin document without loading or executing 25Live UI code.
  const page = await context.newPage();
  await page.route(requestPageUrl, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>25Live inventory</title>",
    }),
  );
  await page.goto(requestPageUrl);
  return page;
}

async function readJson(page: Page, url: string, operation: string): Promise<unknown> {
  try {
    return await page.evaluate(async (url): Promise<unknown> => {
      const response = await fetch(url, {
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error();
      return response.json();
    }, url);
  } catch {
    throw new Error(`25Live ${operation} request failed.`);
  }
}

export function isSignedIn(input: unknown) {
  const status = statusSchema.safeParse(input);
  if (!status.success) throw new Error("25Live returned an unrecognized sign-in status.");
  return "login_response" in status.data;
}

async function signedIn(page: Page) {
  return isSignedIn(await readJson(page, loginStatus, "sign-in status"));
}

function isDuoUrl(url: string) {
  const { protocol, hostname } = new URL(url);
  return (
    protocol === "https:" &&
    (hostname === "duosecurity.com" || hostname.endsWith(".duosecurity.com"))
  );
}

interface SignInFrame {
  url(): string;
  getByRole(
    role: "button",
    options: { name: string; exact: true },
  ): Pick<Locator, "isVisible" | "click">;
  locator(selector: string): Pick<Locator, "isVisible" | "click"> & {
    first(): Pick<Locator, "isVisible">;
  };
}

interface SignInPage extends SignInFrame {
  isClosed(): boolean;
  frames(): SignInFrame[];
}

async function duoRequired(page: SignInPage) {
  return (
    page.frames().some((frame) => isDuoUrl(frame.url())) ||
    (await page.locator("#duo_iframe, #trust-browser-button").first().isVisible())
  );
}

async function submitCredentials(page: Page, credentials: Credentials | undefined) {
  if (await duoRequired(page)) return;
  if (new URL(page.url()).origin !== cmuOrigin) return;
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
    throw new Error("Could not submit the CMU sign-in form.");
  }
}

export async function waitForSignIn(page: SignInPage, checkSession: () => Promise<boolean>) {
  let deadline = Date.now() + signInTimeout;
  let waitingForDuo = false;
  let checkedTrustBrowser = false;
  let clickedTrustBrowser = false;
  while (!page.isClosed() && Date.now() < deadline) {
    const url = page.url();
    if (new URL(url).origin === appOrigin && (await checkSession())) {
      if (waitingForDuo) {
        console.log(
          clickedTrustBrowser
            ? "25Live session confirmed after Duo device confirmation."
            : "25Live session confirmed after Duo. No device confirmation button was observed.",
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
        if (!isDuoUrl(frameUrl) && new URL(frameUrl).origin !== cmuOrigin) continue;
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
        console.log("Confirmed Duo's trust-browser prompt. Waiting for the 25Live session.");
        break;
      }
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
  }
  if (waitingForDuo && !clickedTrustBrowser && !page.isClosed()) {
    throw new Error(
      "Duo sign-in timed out before the 25Live session was confirmed. Snapshot not published.",
    );
  }
  if (clickedTrustBrowser) {
    throw new Error(
      "25Live sign-in did not complete after the Duo trust prompt. Snapshot not published.",
    );
  }
  throw new Error("25Live sign-in did not complete. Snapshot not published.");
}

async function authenticate(context: BrowserContext, requestPage: Page, credentials?: Credentials) {
  if (await signedIn(requestPage)) {
    console.log("Reusing the saved 25Live session. No Duo sign-in needed.");
    return;
  }
  const page =
    context.pages().find((candidate) => candidate !== requestPage) ?? (await context.newPage());
  try {
    await page.goto(signInUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
  } catch {
    throw new Error("Could not open CMU sign-in from 25Live.");
  }
  await submitCredentials(page, credentials);
  await waitForSignIn(page, () => signedIn(requestPage));
}

async function logSessionMetadata(context: BrowserContext, stage: "before" | "after") {
  try {
    const cookies = await context.cookies([loginStatus, cmuOrigin]);
    const sessionOnly = cookies.filter(({ expires }) => expires === -1).length;
    console.log(
      `25Live profile ${stage} authentication: ${sessionOnly} session-only, ${cookies.length - sessionOnly} persistent 25Live/CMU cookies.`,
    );
  } catch {
    console.log(`25Live profile cookie counts unavailable ${stage} authentication.`);
  }
}

interface BrowserOptions {
  profile: string;
  credentials?: Credentials;
}

export async function with25LiveSession<T>(
  options: BrowserOptions,
  read: (readEndpoint: (path: string, operation: string) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  await mkdir(options.profile, { recursive: true, mode: 0o700 });
  const profileExists = await stat(join(options.profile, "Default")).then(
    (entry) => entry.isDirectory(),
    () => false,
  );
  console.log(`25Live Chromium profile on disk: ${profileExists ? "existing" : "new"}.`);
  let context: BrowserContext;
  try {
    context = await chromium.launchPersistentContext(options.profile, {
      channel: "chromium",
      headless: true,
      timeout: 25_000,
    });
  } catch {
    throw new Error(
      "Could not start Chromium. Check that it is installed and the profile is not in use.",
    );
  }
  try {
    const requestPage = await openRequestPage(context);
    await logSessionMetadata(context, "before");
    await authenticate(context, requestPage, options.credentials);
    await logSessionMetadata(context, "after");
    const result = await read((path, operation) =>
      readJson(requestPage, `${base}/${path}`, operation),
    );
    if (!(await signedIn(requestPage)))
      throw new Error("25Live session expired during extraction.");
    return result;
  } finally {
    await context.close();
  }
}

export async function runBrowser(options: BrowserOptions) {
  const inventory = await with25LiveSession(options, (read) => read(spacesPath, "inventory"));
  return parseInventory(inventory);
}
