import { db } from "@cmumaps/db/client";
import { sql } from "drizzle-orm";
import { getSearchContext } from "../utils/search/build.ts";
import { buildGraph } from "./pathService.ts";
import { createRefreshableSnapshot } from "./refreshableSnapshot.ts";

export const mapCache = createRefreshableSnapshot(async () => {
  return db.transaction(
    async (tx) => {
      // Acquire table locks before reading. TRUNCATE is not MVCC-safe, so a snapshot
      // alone cannot protect readers from an overlapping refill. Printer is locked
      // first by dataflow before it truncates the other map tables.
      await tx.execute(
        sql`LOCK TABLE "Printer", "Building", "Floor", "Room", "Alias", "Node", "Edge" IN ACCESS SHARE MODE`,
      );
      const search = await getSearchContext(tx);
      const graph = await buildGraph(tx);
      const buildings = await tx.query.building.findMany();
      const lengths = Object.values(search.documents).map((doc) => doc.numTerms);
      const avgDl = lengths.reduce((sum, length) => sum + length, 0) / (lengths.length || 1);
      return { search: { ...search, avgDl }, graph, buildings };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
});
