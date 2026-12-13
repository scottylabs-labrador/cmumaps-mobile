import type { GeoCoordinate } from "@cmumaps/common";
import { getSearchContext } from "../utils/search/build.ts";
import { parseQuery } from "../utils/search/parse.ts";
import { BM25Term, distanceWeightedScore, rankNearbyRooms, topN } from "../utils/search/rank.ts";
import type { Document } from "../utils/search/types.ts";

export const DEFAULT_NUM_RESULTS = 20;

// Cache the search context (index, documents, and avgDl)
let searchContextCache:
  | (Awaited<ReturnType<typeof getSearchContext>> & {
      avgDl: number;
    })
  | null = null;

/**
 * Calculate average document length from a collection of documents.
 */
function calculateAvgDl(documents: Record<string, Document>): number {
  const numDocs = Object.keys(documents).length;
  if (numDocs === 0) return 0;
  let total = 0;
  for (const doc of Object.values(documents)) {
    total += doc.numTerms;
  }
  return total / numDocs;
}

async function getOrBuildSearchContext() {
  if (!searchContextCache) {
    console.log("Building search context...");
    const context = await getSearchContext();

    const avgDl = calculateAvgDl(context.documents);
    const numDocs = Object.keys(context.documents).length;

    searchContextCache = { ...context, avgDl };
    console.log(`Search context built with ${numDocs} documents (avgDl: ${avgDl.toFixed(2)})`);
  }
  return searchContextCache;
}

async function scoreSearch(query: string, lat?: number, lon?: number) {
  const startTime = Date.now();

  // Get or build search context
  const { index, documents, avgDl } = await getOrBuildSearchContext();

  // Parse query into trigrams
  const queryTerms = parseQuery(query);
  const pos: GeoCoordinate | undefined =
    lat !== undefined && lon !== undefined ? { latitude: lat, longitude: lon } : undefined;

  const numDocs = Object.keys(documents).length;

  const overallScores = new Map<string, number>();

  console.log(
    `Starting search for query: ${query} (${queryTerms.length} terms) at ${Date.now() - startTime}ms`,
  );

  // For each term in the query
  for (const word of queryTerms) {
    const relDocs = index[word];
    if (!relDocs || relDocs.length === 0) {
      continue;
    }

    const docFreq = relDocs.length;

    // Score each document containing this term
    for (const [docId, termFreq] of relDocs) {
      const doc = documents[docId];
      if (!doc) continue;

      const docLen = doc.numTerms;
      const score = BM25Term(termFreq, docLen, docFreq, numDocs, avgDl);

      // Accumulate scores
      const currentScore = overallScores.get(docId) ?? 0;
      overallScores.set(docId, currentScore + score);
    }

    console.log(`Processed word '${word}' at ${Date.now() - startTime}ms`);
  }

  // Apply distance weighting for rooms if position is provided
  const scoredDocs: [string, number][] = Array.from(overallScores.entries()).map(
    ([docId, score]) => {
      const doc = documents[docId];
      if (doc.type === "room") {
        return [docId, distanceWeightedScore(doc, pos, score)];
      }
      return [docId, score];
    },
  );

  console.log(`Overall scores calculated at ${Date.now() - startTime}ms`);
  return { documents, scoredDocs };
}

export const searchService = {
  async nearbyRooms(position: GeoCoordinate): Promise<Document[]> {
    const { documents } = await getOrBuildSearchContext();
    return rankNearbyRooms(documents, position);
  },

  async search(query: string, n?: number, lat?: number, lon?: number): Promise<Document[]> {
    const { documents, scoredDocs } = await scoreSearch(query, lat, lon);
    return topN(scoredDocs, n ?? DEFAULT_NUM_RESULTS, true).map(([docId]) => documents[docId]);
  },

  async searchPage(query: string, offset: number, limit: number, lat?: number, lon?: number) {
    const { documents, scoredDocs } = await scoreSearch(query, lat, lon);
    const end = offset + limit;
    // Break score ties by the unique index key so a tie cannot shift a page boundary.
    scoredDocs.sort(
      ([keyA, scoreA], [keyB, scoreB]) =>
        scoreB - scoreA || (keyA < keyB ? -1 : keyA > keyB ? 1 : 0),
    );
    return {
      items: scoredDocs.slice(offset, end).map(([docId]) => documents[docId]),
      nextOffset: end < scoredDocs.length ? end : null,
    };
  },
};

// Build search context on startup for faster first request and easier debugging
getOrBuildSearchContext().catch((err) => {
  console.error("Failed to build search context on startup:", err);
});
