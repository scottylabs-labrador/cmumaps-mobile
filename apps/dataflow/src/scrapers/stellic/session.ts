import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import {
  createStellicRequester,
  extractCsrfToken,
  fetchStudentProfile,
  STELLIC_COURSES_APP_URL,
  type StellicCredentials,
  type StellicStudentProfile,
} from "./client.ts";

export interface StellicSession {
  credentials: StellicCredentials;
  profile: StellicStudentProfile;
}

/**
 * Normalizes a pasted Cookie header string (accepting an optional leading "Cookie:" prefix
 * or surrounding quotes) and extracts the required csrftoken and sessionid cookies.
 */
export function parseStellicCookieInput(raw: string): StellicCredentials {
  let cookie = raw.trim();
  if (/^cookie\s*:/i.test(cookie)) {
    cookie = cookie.replace(/^cookie\s*:/i, "").trim();
  }
  if (
    (cookie.startsWith('"') && cookie.endsWith('"')) ||
    (cookie.startsWith("'") && cookie.endsWith("'"))
  ) {
    cookie = cookie.slice(1, -1).trim();
  }
  if (!cookie) {
    throw new Error("Stellic Cookie input is empty.");
  }
  const hasSessionId = cookie.split(";").some((part) => {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    return (
      eq > 0 && trimmed.slice(0, eq).trim() === "sessionid" && trimmed.slice(eq + 1).length > 0
    );
  });
  if (!hasSessionId) {
    throw new Error(
      'Stellic Cookie header is missing "sessionid". Copy the full Cookie header from DevTools on academicaudit.andrew.cmu.edu.',
    );
  }
  const csrfToken = extractCsrfToken(cookie);
  return { cookie, csrfToken };
}

export async function verifyStellicCookieInput(
  raw: string,
  fetchImpl?: Parameters<typeof createStellicRequester>[1] extends infer O
    ? O extends { fetchImpl?: infer F }
      ? F
      : never
    : never,
): Promise<StellicSession> {
  const credentials = parseStellicCookieInput(raw);
  const requester = createStellicRequester(credentials, { maxAttempts: 2, fetchImpl });
  const profile = await fetchStudentProfile(requester);
  return { credentials, profile };
}

/**
 * Loads a Stellic Cookie header from a private local file (never CLI arguments or git)
 * and verifies it against getstudentprofile.
 */
export async function readStellicSessionFromCookieFile(
  cookieFilePath: string,
): Promise<StellicSession> {
  const raw = await readFile(cookieFilePath, "utf8");
  return verifyStellicCookieInput(raw);
}

/**
 * Reads a Stellic Cookie header from piped stdin or prompts interactively in the terminal,
 * then verifies it against getstudentprofile.
 */
export async function promptStellicSession(
  io: {
    input?: NodeJS.ReadableStream & { isTTY?: boolean };
    output?: NodeJS.WritableStream;
    fetchImpl?: Parameters<typeof verifyStellicCookieInput>[1];
  } = {},
): Promise<StellicSession> {
  const input = io.input ?? process.stdin;
  const output = io.output ?? process.stderr;

  let raw: string;
  if (input.isTTY) {
    output.write(
      `Sign in to ${STELLIC_COURSES_APP_URL} in your browser, open DevTools -> Network, and copy the request "Cookie" header.\n`,
    );
    const rl = createInterface({ input, output });
    try {
      raw = await rl.question("Paste Stellic Cookie header: ");
    } finally {
      rl.close();
    }
  } else {
    const chunks: string[] = [];
    for await (const chunk of input) {
      chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    }
    raw = chunks.join("");
  }

  return verifyStellicCookieInput(raw, io.fetchImpl);
}
