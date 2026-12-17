import { db } from "@cmumaps/db/client";
import { sql } from "drizzle-orm";
import { getEaterySearchContext } from "../utils/search/build.ts";
import { createRefreshableSnapshot } from "./refreshableSnapshot.ts";

// Food Scope search data. It refreshes on its own schedule: the dining scrape rewrites the
// Eatery table well after the map refill, so neither refresh has to wait for the other.
export const eateryCache = createRefreshableSnapshot(async () => {
  return db.transaction(
    async (tx) => {
      // Lock the tables we read in dataflow's TRUNCATE order before taking a snapshot.
      // TRUNCATE is not MVCC-safe.
      await tx.execute(sql`LOCK TABLE "Room", "Node", "Eatery" IN ACCESS SHARE MODE`);
      return getEaterySearchContext(tx);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
});
