import { db } from "@cmumaps/db/client";
import { sql } from "drizzle-orm";
import { getSearchContext } from "../utils/search/build.ts";
import { buildGraph } from "./pathService.ts";
import { createRefreshableSnapshot } from "./refreshableSnapshot.ts";

export const mapCache = createRefreshableSnapshot(async () => {
  return db.transaction(
    async (tx) => {
      // Lock the tables we read in dataflow's TRUNCATE order before taking a
      // snapshot. TRUNCATE is not MVCC-safe.
      await tx.execute(
        sql`LOCK TABLE "Building", "Floor", "Room", "Alias", "Node", "Edge", "Printer", "Eatery" IN ACCESS SHARE MODE`,
      );
      const graph = await buildGraph(tx);
      const search = await getSearchContext(tx, graph);
      const buildings = await tx.query.building.findMany();
      const lengths = Object.values(search.documents).map((doc) => doc.numTerms);
      const avgDl = lengths.reduce((sum, length) => sum + length, 0) / (lengths.length || 1);
      return { search: { ...search, avgDl }, graph, buildings };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
});
