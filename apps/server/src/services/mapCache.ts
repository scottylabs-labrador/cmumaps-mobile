import { db } from "@cmumaps/db/client";
import { getSearchContext } from "../utils/search/build.ts";
import { buildGraph } from "./pathService.ts";
import { createRefreshableSnapshot } from "./refreshableSnapshot.ts";

export const mapCache = createRefreshableSnapshot(async () => {
  return db.transaction(
    async (tx) => {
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
