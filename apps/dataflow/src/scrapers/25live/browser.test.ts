import { afterEach, expect, test, vi } from "vite-plus/test";
import { waitForSignIn } from "./browser.ts";

function simulateSignIn() {
  let url = "https://api-example.duosecurity.com";
  let approved = false;
  const click = vi.fn(async () => {
    url = "https://25live.collegenet.com/pro/cmu";
  });
  return {
    page: {
      url: () => url,
      isClosed: () => false,
      frames: () => [{ url: () => url }],
      locator: (selector: string) => ({
        click,
        isVisible: async () => selector === "#trust-browser-button" && approved,
        first: () => ({ isVisible: async () => false }),
      }),
    },
    approve: () => {
      approved = true;
    },
    click,
    checkSession: vi.fn(async () => true),
  };
}

afterEach(() => vi.useRealTimers());

test("waits past the ordinary sign-in timeout for Duo before trusting the browser", async () => {
  vi.useFakeTimers();
  const flow = simulateSignIn();
  const result = waitForSignIn(flow.page, flow.checkSession);

  await vi.advanceTimersByTimeAsync(45_000);
  expect(flow.click).not.toHaveBeenCalled();
  expect(flow.checkSession).not.toHaveBeenCalled();

  flow.approve();
  await vi.advanceTimersByTimeAsync(1_000);
  await result;
  expect(flow.click).toHaveBeenCalledOnce();
  expect(flow.checkSession).toHaveBeenCalledOnce();
});

test("times out without confirming a session when Duo approval never arrives", async () => {
  vi.useFakeTimers();
  const flow = simulateSignIn();
  const result = expect(waitForSignIn(flow.page, flow.checkSession)).rejects.toThrow(
    "Duo approval timed out. Snapshot not published.",
  );
  await vi.advanceTimersByTimeAsync(180_000);
  await result;
  expect(flow.click).not.toHaveBeenCalled();
  expect(flow.checkSession).not.toHaveBeenCalled();
});
