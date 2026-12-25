import type { BrowserContext } from "playwright";
import type { TartanConnectEvent } from "../../schemas/tartanconnect-events.ts";
import { type Credentials, readJson, submitCredentials, waitForSignIn } from "../cmu/browser.ts";
import { eventsListUrl, parseEventRows } from "./events.ts";

const tartanOrigin = "https://tartanconnect.cmu.edu";
const campusGroupsOrigin = "https://www.campusgroups.com";
// TartanConnect's Andrew ID sign-in. It hands off to login.cmu.edu, the same IdP 25Live uses,
// so a CMU session that is already open in this browser context can skip a second Duo prompt.
const andrewIdLoginUrl = `${campusGroupsOrigin}/shibboleth/login?idp=tepper`;
const signInTimeout = 25_000;

async function signedIn(context: BrowserContext) {
  const cookies = await context.cookies([tartanOrigin, campusGroupsOrigin]);
  return cookies.some(({ name }) => name === "cg_auth");
}

/**
 * Signs in to TartanConnect inside an existing Chromium context and returns the
 * signed-in event list.
 */
export async function readTartanConnectEvents(
  context: BrowserContext,
  credentials?: Credentials,
): Promise<TartanConnectEvent[]> {
  const page = await context.newPage();
  try {
    await page.goto(andrewIdLoginUrl, { waitUntil: "domcontentloaded", timeout: signInTimeout });
    await submitCredentials(page, credentials);
    await waitForSignIn(page, () => signedIn(context), {
      appOrigin: tartanOrigin,
      label: "TartanConnect",
    });
    return parseEventRows(await readJson(page, eventsListUrl(), "TartanConnect events"));
  } finally {
    await page.close().catch(() => {});
  }
}
