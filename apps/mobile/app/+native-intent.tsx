import { isSafariAuthCallback } from "../src/auth/safariAuthCallback";

export const redirectSystemPath = ({ path }: { path: string }) =>
  // The auth listener consumes this link. Keep the current route and its params unchanged.
  isSafariAuthCallback(path) ? null : path;
