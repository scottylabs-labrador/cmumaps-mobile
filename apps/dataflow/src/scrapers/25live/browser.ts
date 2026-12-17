import { mkdir } from "node:fs/promises";
import { chromium, type BrowserContext, type Page } from "playwright";
import { z } from "zod";
import { parseInventory } from "./inventory.ts";

const base = "https://25live.collegenet.com/25live/data/cmu/run";
const loginStatus = `${base}/login.json?caller=AuthDao.getLogin`;
const signInUrl = `${base}/login.shibboleth`;
const spacesUrl = `${base}/spaces.json?scope=extended&include=layouts+features+categories+text+attributes`;
const cmuOrigin = "https://login.cmu.edu";
const appOrigin = new URL(base).origin;
const requestPageUrl = `${appOrigin}/cmumaps-25live-request`;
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

async function duoRequired(page: Page) {
  return (
    page.frames().some((frame) => isDuoUrl(frame.url())) ||
    (await page.locator("#duo_iframe, #trust-browser-button").first().isVisible())
  );
}

async function submitCredentials(page: Page, credentials: Credentials | undefined) {
  if (await duoRequired(page)) throw new Error("Duo approval required. Snapshot not published.");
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

async function authenticate(context: BrowserContext, requestPage: Page, credentials?: Credentials) {
  if (await signedIn(requestPage)) return;
  const page =
    context.pages().find((candidate) => candidate !== requestPage) ?? (await context.newPage());
  try {
    await page.goto(signInUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
  } catch {
    throw new Error("Could not open CMU sign-in from 25Live.");
  }
  await submitCredentials(page, credentials);

  const deadline = Date.now() + 30_000;
  while (!page.isClosed() && Date.now() < deadline) {
    if (await duoRequired(page)) {
      throw new Error("Duo approval required. Snapshot not published.");
    }
    if (new URL(page.url()).origin === appOrigin && (await signedIn(requestPage))) return;
    await Bun.sleep(500);
  }
  throw new Error("25Live sign-in did not complete. Check credentials.");
}

export async function runBrowser(options: { profile: string; credentials?: Credentials }) {
  await mkdir(options.profile, { recursive: true, mode: 0o700 });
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
    await authenticate(context, requestPage, options.credentials);
    const inventory = await readJson(requestPage, spacesUrl, "inventory");
    if (!(await signedIn(requestPage)))
      throw new Error("25Live session expired during extraction.");
    return parseInventory(inventory);
  } finally {
    await context.close();
  }
}
