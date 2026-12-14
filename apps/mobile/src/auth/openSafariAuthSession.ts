import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { matchesSafariAuthCallback } from "./safariAuthCallback";

let active = false;

export const openSafariAuthSession: typeof WebBrowser.openAuthSessionAsync = async (
  url,
  callbackURL,
) => {
  if (!callbackURL || active) throw new Error("Unable to open CMU sign-in.");
  active = true;
  let subscription: ReturnType<typeof Linking.addEventListener> | undefined;
  try {
    let received = false;
    const callback = new Promise<WebBrowser.WebBrowserAuthSessionResult>((resolve) => {
      subscription = Linking.addEventListener("url", ({ url: incoming }) => {
        if (received || !matchesSafariAuthCallback(incoming, callbackURL)) return;
        received = true;
        resolve({ type: "success", url: incoming });
      });
    });
    const browser = WebBrowser.openBrowserAsync(url).then((result) => {
      if (result.type === "cancel" || result.type === "dismiss") return result;
      throw new Error("Unable to open the sign-in browser.");
    });
    const result = await Promise.race([callback, browser]);
    if (result.type === "success") {
      try {
        await WebBrowser.dismissBrowser();
      } catch {
        // iOS may already have closed the browser when opening the callback link.
      }
    }
    return result;
  } finally {
    subscription?.remove();
    active = false;
  }
};
