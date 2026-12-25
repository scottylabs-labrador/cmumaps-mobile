import type { BrowserContext, Page } from "playwright";
import { z } from "zod";
import {
  CMU_LOGIN_ORIGIN,
  type Credentials,
  readJson,
  submitCredentials,
  waitForSignIn,
} from "../cmu/browser.ts";

const base = "https://25live.collegenet.com/25live/data/cmu/run";
const loginStatus = `${base}/login.json?caller=AuthDao.getLogin`;
const signInUrl = `${base}/login.shibboleth`;
export const SPACES_PATH =
  "spaces.json?scope=extended&include=layouts+features+categories+text+attributes+hours+contacts+direct_schedule";
const appOrigin = new URL(base).origin;
const requestPageUrl = `${appOrigin}/cmumaps-25live-request`;
const statusSchema = z.union([
  z.object({ login_response: z.object({ login: z.object({ success: z.literal("T") }) }) }),
  z.object({ login_remote: z.object({ login: z.object({ login_url: z.literal(signInUrl) }) }) }),
]);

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

export function isSignedIn(input: unknown) {
  const status = statusSchema.safeParse(input);
  if (!status.success) throw new Error("25Live returned an unrecognized sign-in status.");
  return "login_response" in status.data;
}

async function signedIn(page: Page) {
  return isSignedIn(await readJson(page, loginStatus, "25Live sign-in status"));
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
  await waitForSignIn(page, () => signedIn(requestPage), { appOrigin, label: "25Live" });
}

async function logSessionMetadata(context: BrowserContext, stage: "before" | "after") {
  try {
    const cookies = await context.cookies([loginStatus, CMU_LOGIN_ORIGIN]);
    const sessionOnly = cookies.filter(({ expires }) => expires === -1).length;
    console.log(
      `25Live profile ${stage} authentication: ${sessionOnly} session-only, ${cookies.length - sessionOnly} persistent 25Live/CMU cookies.`,
    );
  } catch {
    console.log(`25Live profile cookie counts unavailable ${stage} authentication.`);
  }
}

export async function with25LiveSession<T>(
  context: BrowserContext,
  credentials: Credentials | undefined,
  read: (readEndpoint: (path: string, operation: string) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  const requestPage = await openRequestPage(context);
  try {
    await logSessionMetadata(context, "before");
    await authenticate(context, requestPage, credentials);
    await logSessionMetadata(context, "after");
    const result = await read((path, operation) =>
      readJson(requestPage, `${base}/${path}`, `25Live ${operation}`),
    );
    if (!(await signedIn(requestPage))) {
      throw new Error("25Live session expired during extraction.");
    }
    return result;
  } finally {
    await requestPage.close().catch(() => {});
  }
}
