import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  social: vi.fn(),
  email: vi.fn(),
  signOut: vi.fn(),
  notifySession: vi.fn(),
  expoClient: vi.fn(),
  platform: { OS: "android" },
}));
vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({
    signIn: { social: mocks.social, email: mocks.email },
    signOut: mocks.signOut,
  }),
}));
vi.mock("@better-auth/expo/client", () => ({ expoClient: mocks.expoClient }));
vi.mock("expo-crypto", () => ({ randomUUID: () => "test-attempt" }));
vi.mock("expo-linking", () => ({
  createURL: (path: string, { queryParams }: { queryParams: Record<string, string> }) =>
    `cmumaps://${path}?${new URLSearchParams(queryParams)}`,
}));
vi.mock("expo-secure-store", () => ({}));
vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("@/env", () => ({ env: { serverUrl: "https://example.invalid" } }));
vi.mock("./openSafariAuthSession", () => ({ openSafariAuthSession: vi.fn() }));
vi.mock("./sessionEvents", () => ({ notifySession: mocks.notifySession }));

import { APP_REVIEW_EMAIL } from "@cmumaps/common";
import { openSafariAuthSession } from "./openSafariAuthSession";

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  mocks.platform.OS = "android";
});

describe("mobile auth client", () => {
  test.each(["/GHC/3?dst=GHC%3A3000", "GHC/3?dst=GHC%3A3000"])(
    "preserves a relative callback for %s",
    async (returnPath) => {
      const { signIn } = await import("./client");
      await signIn(returnPath);
      expect(mocks.expoClient.mock.calls[0]?.[0]).not.toHaveProperty("openAuthSession");
      expect(mocks.social).toHaveBeenCalledWith({
        provider: "keycloak",
        callbackURL: "/GHC/3?dst=GHC%3A3000",
      });
    },
  );

  test("iOS uses Safari View Controller with an attempt-specific callback", async () => {
    mocks.platform.OS = "ios";
    const { signIn } = await import("./client");
    await signIn("/GHC/3?dst=GHC%3A3000");
    expect(mocks.expoClient).toHaveBeenCalledWith(
      expect.objectContaining({ openAuthSession: openSafariAuthSession }),
    );
    expect(mocks.social).toHaveBeenCalledWith({
      provider: "keycloak",
      callbackURL: "cmumaps:///GHC/3?dst=GHC%3A3000&cmuMapsAuthAttempt=test-attempt",
    });
  });

  test("iOS guards OAuth state until the pending attempt settles", async () => {
    mocks.platform.OS = "ios";
    const { signIn } = await import("./client");
    const pending = Promise.withResolvers<void>();
    mocks.social.mockReturnValueOnce(pending.promise);
    const first = signIn("/");
    await expect(signIn("/")).rejects.toThrow("already in progress");
    expect(mocks.social).toHaveBeenCalledTimes(1);
    pending.reject(new Error("offline"));
    await expect(first).rejects.toThrow("offline");
    await signIn("/");
    expect(mocks.social).toHaveBeenCalledTimes(2);
  });

  test("review credentials use only the designated account", async () => {
    mocks.platform.OS = "ios";
    const { signInWithPassword } = await import("./client");
    await signInWithPassword("review secret");
    expect(mocks.email).toHaveBeenCalledWith({
      email: APP_REVIEW_EMAIL,
      password: "review secret",
    });
  });

  test("confirmed sign-out notifies the session boundary", async () => {
    const { signOut } = await import("./client");
    mocks.signOut.mockResolvedValue({ error: null });
    await signOut();
    expect(mocks.notifySession).toHaveBeenCalledExactlyOnceWith("signed-out");
  });

  test.each(["server", "network"])("failed sign-out preserves private state: %s", async (kind) => {
    const { signOut } = await import("./client");
    if (kind === "server")
      mocks.signOut.mockResolvedValue({ error: { message: "Unable to sign out." } });
    else mocks.signOut.mockRejectedValue(new Error("offline"));
    await expect(signOut()).rejects.toThrow();
    expect(mocks.notifySession).not.toHaveBeenCalled();
  });
});
