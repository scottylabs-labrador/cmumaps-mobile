import { beforeEach, expect, test, vi } from "vite-plus/test";
import { redirectSystemPath } from "../../app/+native-intent";
import { openSafariAuthSession } from "./openSafariAuthSession";

const mocks = vi.hoisted(() => ({
  listen: vi.fn<(type: string, listener: (event: { url: string }) => void) => void>(),
  remove: vi.fn(),
  open: vi.fn(),
  dismiss: vi.fn(),
}));

vi.mock("expo-linking", () => ({
  addEventListener: (type: string, listener: (event: { url: string }) => void) => {
    mocks.listen(type, listener);
    return { remove: mocks.remove };
  },
}));
vi.mock("expo-web-browser", () => ({
  openBrowserAsync: mocks.open,
  dismissBrowser: mocks.dismiss,
}));

const proxy = "https://local.cmumaps.com/api/auth/expo-authorization-proxy";
const callback = "exp://127.0.0.1:8081/--/GHC/3?dst=GHC%3A3000&cmuMapsAuthAttempt=nonce";
const emit = (url: string) => mocks.listen.mock.lastCall?.[1]({ url });

beforeEach(() => vi.resetAllMocks());

test("listens before presenting and only delivers the expected callback once", async () => {
  mocks.open.mockImplementation(() => {
    expect(mocks.listen).toHaveBeenCalledOnce();
    return new Promise(() => {});
  });
  const pending = openSafariAuthSession(proxy, callback);
  emit(`${callback.replace("8081", "8082")}&cookie=fake`);
  emit(`${callback.replace("nonce", "old")}&cookie=fake`);
  emit(`${callback.replace("/GHC/3", "/GHC/4")}&cookie=fake`);
  emit(callback);
  emit(`${callback}&cookie=a&cookie=b`);
  expect(mocks.dismiss).not.toHaveBeenCalled();
  const resultURL = `${callback}&cookie=test`;
  emit(resultURL);
  emit(resultURL);
  await expect(pending).resolves.toEqual({ type: "success", url: resultURL });
  expect(mocks.open).toHaveBeenCalledExactlyOnceWith(proxy);
  expect(mocks.dismiss).toHaveBeenCalledOnce();
  expect(mocks.remove).toHaveBeenCalledOnce();
});

test.each(["cancel", "dismiss"])("releases the listener on browser %s", async (type) => {
  mocks.open.mockResolvedValue({ type });
  await expect(openSafariAuthSession(proxy, callback)).resolves.toEqual({ type });
  expect(mocks.remove).toHaveBeenCalledOnce();
  expect(mocks.dismiss).not.toHaveBeenCalled();
});

test("cleans up on launch failure and permits a retry", async () => {
  mocks.open
    .mockRejectedValueOnce(new Error("launch failed"))
    .mockResolvedValue({ type: "cancel" });
  await expect(openSafariAuthSession(proxy, callback)).rejects.toThrow("launch failed");
  await expect(openSafariAuthSession(proxy, callback)).resolves.toEqual({ type: "cancel" });
  expect(mocks.remove).toHaveBeenCalledTimes(2);
});

test("rejects concurrent opens and handles a browser already closed by iOS", async () => {
  mocks.open.mockReturnValue(new Promise(() => {}));
  mocks.dismiss.mockRejectedValue(new Error("already closed"));
  const pending = openSafariAuthSession(proxy, callback);
  await expect(openSafariAuthSession(proxy, callback)).rejects.toThrow();
  emit(`${callback}&cookie=test`);
  await expect(pending).resolves.toMatchObject({ type: "success" });
  expect(mocks.open).toHaveBeenCalledOnce();
  expect(mocks.remove).toHaveBeenCalledOnce();
});

test("keeps auth return links out of the router without swallowing regular links", () => {
  expect(redirectSystemPath({ path: `${callback}&cookie=test` })).toBeNull();
  expect(redirectSystemPath({ path: "cmumaps:///GHC/3?dst=GHC%3A3000" })).toBe(
    "cmumaps:///GHC/3?dst=GHC%3A3000",
  );
});
