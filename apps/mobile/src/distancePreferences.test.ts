import { beforeEach, expect, test, vi } from "vite-plus/test";

const { getItemAsync, setItemAsync } = vi.hoisted(() => ({
  getItemAsync: vi.fn<() => Promise<string | null>>(),
  setItemAsync: vi.fn<(key: string, value: string) => Promise<void>>(),
}));

vi.mock("expo-secure-store", () => ({ getItemAsync, setItemAsync }));

const loadPreferences = async () => {
  vi.resetModules();
  const { useDistancePreferences } = await import("./distancePreferences");
  return useDistancePreferences;
};

beforeEach(() => {
  getItemAsync.mockReset().mockResolvedValue(null);
  setItemAsync.mockReset().mockResolvedValue(undefined);
});

test.each([null, "unknown"])("defaults to feet when the saved value is %s", async (saved) => {
  getItemAsync.mockResolvedValue(saved);
  const preferences = await loadPreferences();
  expect(preferences.getState().unit).toBe("feet");
});

test("updates immediately and restores the choice on a fresh load", async () => {
  let saved: string | null = null;
  getItemAsync.mockImplementation(async () => saved);
  setItemAsync.mockImplementation(async (_key, unit) => {
    saved = unit;
  });
  const preferences = await loadPreferences();
  preferences.getState().setUnit("meters");
  expect(preferences.getState().unit).toBe("meters");
  await vi.waitFor(() => expect(saved).toBe("meters"));
  const reloaded = await loadPreferences();
  await vi.waitFor(() => expect(reloaded.getState().unit).toBe("meters"));
});

test("a late storage read cannot overwrite a newer selection", async () => {
  const read = Promise.withResolvers<string | null>();
  getItemAsync.mockReturnValue(read.promise);
  const preferences = await loadPreferences();
  preferences.getState().setUnit("feet");
  read.resolve("meters");
  await read.promise;
  expect(preferences.getState().unit).toBe("feet");
});

test("writes changes in order and continues after a failed write", async () => {
  const firstWrite = Promise.withResolvers<void>();
  setItemAsync.mockReturnValueOnce(firstWrite.promise);
  const preferences = await loadPreferences();
  preferences.getState().setUnit("meters");
  preferences.getState().setUnit("feet");
  await vi.waitFor(() => expect(setItemAsync).toHaveBeenCalledTimes(1));
  firstWrite.reject(new Error("Storage unavailable"));
  await vi.waitFor(() =>
    expect(setItemAsync.mock.calls.map(([, unit]) => unit)).toEqual(["meters", "feet"]),
  );
  expect(preferences.getState().unit).toBe("feet");
});
