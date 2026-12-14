import { APP_REVIEW_EMAIL } from "@cmumaps/common";
import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import { randomUUID } from "expo-crypto";
import * as Linking from "expo-linking";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { env } from "@/env";
import { openSafariAuthSession } from "./openSafariAuthSession";
import { safariAuthReturnPath } from "./safariAuthCallback";
import { notifySession } from "./sessionEvents";

export const authClient = createAuthClient({
  baseURL: env.serverUrl,
  plugins: [
    expoClient({
      scheme: "cmumaps",
      storagePrefix: "cmumaps",
      storage: SecureStore,
      ...(Platform.OS === "ios" && { openAuthSession: openSafariAuthSession }),
    }),
  ],
});

let iosSignInPending = false;

export const signIn = async (returnPath: string) => {
  // Relative path: expoClient uses Linking.createURL (cmumaps:// in builds, exp:// in Expo Go).
  const path = returnPath.startsWith("/") ? returnPath : `/${returnPath}`;
  if (Platform.OS !== "ios") {
    return authClient.signIn.social({ provider: "keycloak", callbackURL: path });
  }
  // Take the lock before requesting OAuth state so parallel attempts can't overwrite it.
  if (iosSignInPending) throw new Error("CMU sign-in is already in progress.");
  iosSignInPending = true;
  try {
    const callback = safariAuthReturnPath(path, randomUUID());
    return await authClient.signIn.social({
      provider: "keycloak",
      callbackURL:
        Linking.createURL(callback.path, { queryParams: callback.queryParams }) +
        (callback.fragment ? `#${callback.fragment}` : ""),
    });
  } finally {
    iosSignInPending = false;
  }
};

export const signInWithPassword = (password: string) =>
  authClient.signIn.email({ email: APP_REVIEW_EMAIL, password });

export const signOut = async () => {
  const result = await authClient.signOut();
  if (result.error) throw new Error(result.error.message ?? "Unable to sign out.");
  notifySession("signed-out");
  return result;
};
