import { afterEach, expect, test, vi } from "vite-plus/test";
import { describeLoginPage, settleLoginPage, waitForSignIn } from "./browser.ts";

const appOrigin = "https://25live.collegenet.com";
const signInOptions = { appOrigin, label: "25Live" };

function simulateSignIn(embedded = false) {
  const duoUrl = "https://api-example.duosecurity.com";
  let url = embedded ? "https://login.cmu.edu" : duoUrl;
  let approved = false;
  const click = vi.fn(async () => {
    url = `${appOrigin}/pro/cmu`;
  });
  const frame = (frameUrl: () => string, containsPrompt: boolean) => ({
    url: frameUrl,
    getByRole: (_role: "button", { name }: { name: string }) => ({
      click,
      isVisible: async () =>
        containsPrompt && !embedded && name === "Yes, this is my device" && approved,
    }),
    locator: (selector: string) => ({
      click,
      isVisible: async () =>
        containsPrompt && embedded && selector === "#trust-browser-button" && approved,
      first: () => ({ isVisible: async () => false }),
    }),
  });
  const main = frame(() => url, !embedded);
  const child = frame(() => duoUrl, true);
  return {
    page: {
      ...main,
      isClosed: () => false,
      frames: () => (embedded ? [main, child] : [main]),
    },
    approve: () => {
      approved = true;
    },
    click,
    checkSession: vi.fn(async () => true),
  };
}

afterEach(() => vi.useRealTimers());

test.each([false, true])(
  "waits for Duo approval and completes sign-in (embedded=%s)",
  async (embedded) => {
    vi.useFakeTimers();
    const flow = simulateSignIn(embedded);
    const result = waitForSignIn(flow.page, flow.checkSession, signInOptions);

    await vi.advanceTimersByTimeAsync(45_000);
    expect(flow.click).not.toHaveBeenCalled();
    expect(flow.checkSession).not.toHaveBeenCalled();

    flow.approve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(flow.click).toHaveBeenCalledOnce();
    expect(flow.checkSession).toHaveBeenCalledOnce();
    await result;
  },
);

test("times out without confirming a session when Duo approval never arrives", async () => {
  vi.useFakeTimers();
  const flow = simulateSignIn();
  const result = expect(waitForSignIn(flow.page, flow.checkSession, signInOptions)).rejects.toThrow(
    "Duo sign-in timed out before the 25Live session was confirmed. Snapshot not published.",
  );
  await vi.advanceTimersByTimeAsync(180_000);
  await result;
  expect(flow.click).not.toHaveBeenCalled();
  expect(flow.checkSession).not.toHaveBeenCalled();
});

function loginPage(url: string, visible: Set<string>) {
  return {
    url: () => url,
    isClosed: () => false,
    frames: () => [],
    getByRole: () => ({ isVisible: async () => false, click: async () => {} }),
    locator: (selector: string) => ({
      click: async () => {},
      isVisible: async () => visible.has(selector),
      first: () => ({ isVisible: async () => visible.has(selector) }),
    }),
  };
}

test("waits for a redirected CMU login form to render before submitting", async () => {
  vi.useFakeTimers();
  const visible = new Set<string>();
  const settled = settleLoginPage(loginPage("https://login.cmu.edu/idp/x", visible));
  let done = false;
  void settled.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(done).toBe(false);
  visible.add("#username");
  await vi.advanceTimersByTimeAsync(1_000);
  await settled;
  expect(done).toBe(true);
});

test("describes the login page without its query string", async () => {
  const page = loginPage("https://login.cmu.edu/idp/x?token=secret", new Set(["#username"]));
  const description = await describeLoginPage(page);
  expect(description).toContain("https://login.cmu.edu/idp/x");
  expect(description).toContain("username, password, and login button visible: true, false, false");
  expect(description).not.toContain("secret");
});
