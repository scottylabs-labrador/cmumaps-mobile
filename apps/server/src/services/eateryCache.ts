import { db } from "@cmumaps/db/client";
import { getEaterySearchContext } from "../utils/search/build.ts";
import { createRefreshableSnapshot } from "./refreshableSnapshot.ts";

// Food Scope search data, kept in a separate snapshot from the general map search.
export const eateryCache = createRefreshableSnapshot(async () => {
  return db.transaction((tx) => getEaterySearchContext(tx), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
});
