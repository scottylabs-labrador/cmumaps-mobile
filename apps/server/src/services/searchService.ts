import { dist, type GeoCoordinate, type PrinterCapability } from "@cmumaps/common";
import { parseQuery } from "../utils/search/parse.ts";
import {
  BM25Term,
  distanceWeightedScore,
  isValidSearchPosition,
  rankNearbyRooms,
} from "../utils/search/rank.ts";
import type { Document } from "../utils/search/types.ts";
import { mapCache } from "./mapCache.ts";

export const DEFAULT_NUM_RESULTS = 20;

async function getOrBuildSearchContext() {
  return (await mapCache.get()).search;
}

export interface SearchFilters {
  printerOnly: boolean;
  capabilities: readonly PrinterCapability[];
}

async function scoreSearch(query: string, lat?: number, lon?: number, filters?: SearchFilters) {
  // Get or build search context
  const { index, documents, avgDl } = await getOrBuildSearchContext();

  // Parse query into trigrams
  const queryTerms = parseQuery(query);
  const coordinates =
    lat !== undefined && lon !== undefined ? { latitude: lat, longitude: lon } : undefined;
  const pos = coordinates && isValidSearchPosition(coordinates) ? coordinates : undefined;
  const printerOnly = filters?.printerOnly ?? false;
  const nearbyPrinters =
    pos && (printerOnly || /^(printer|printers|printing)$/iu.test(query.trim()));

  const numDocs = Object.keys(documents).length;

  const overallScores = new Map<string, number>();
  if (printerOnly || nearbyPrinters) {
    for (const [docId, { printer }] of Object.entries(documents)) {
      if (
        printer &&
        (!printerOnly || filters?.capabilities.every((key) => printer.capabilities[key]))
      ) {
        overallScores.set(docId, 0);
      }
    }
  }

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
      if (!doc || (printerOnly && !overallScores.has(docId))) continue;

      const docLen = doc.numTerms;
      const score = BM25Term(termFreq, docLen, docFreq, numDocs, avgDl);

      // Accumulate scores
      const currentScore = overallScores.get(docId) ?? 0;
      overallScores.set(docId, currentScore + score);
    }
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

  const printerDistances = new Map<string, number>();
  if (nearbyPrinters) {
    for (const [id] of scoredDocs) {
      const printer = documents[id]?.printer;
      if (printer) printerDistances.set(id, dist(pos, printer.labelPosition));
    }
  }
  const compare = ([a, scoreA]: [string, number], [b, scoreB]: [string, number]) => {
    const distanceA = printerDistances.get(a);
    const distanceB = printerDistances.get(b);
    if (distanceA !== undefined || distanceB !== undefined) {
      if (distanceA === undefined) return 1;
      if (distanceB === undefined) return -1;
      if (distanceA !== distanceB) return distanceA - distanceB;
    }
    return scoreB - scoreA;
  };
  return { documents, scoredDocs, compare };
}

export const searchService = {
  async nearbyRooms(position: GeoCoordinate): Promise<Document[]> {
    const { documents } = await getOrBuildSearchContext();
    return rankNearbyRooms(documents, position);
  },

  async printer(id: string) {
    const { documents } = await getOrBuildSearchContext();
    return documents[`printer:${id}`]?.printer;
  },

  async search(query: string, n?: number, lat?: number, lon?: number): Promise<Document[]> {
    const { documents, scoredDocs, compare } = await scoreSearch(query, lat, lon);
    return scoredDocs
      .sort(compare)
      .slice(0, n ?? DEFAULT_NUM_RESULTS)
      .map(([docId]) => documents[docId]);
  },

  async searchPage(
    query: string,
    offset: number,
    limit: number,
    lat?: number,
    lon?: number,
    filters?: SearchFilters,
  ) {
    const { documents, scoredDocs, compare } = await scoreSearch(query, lat, lon, filters);
    const end = offset + limit;
    // Break score ties by the unique index key so a tie cannot shift a page boundary.
    scoredDocs.sort((a, b) => compare(a, b) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return {
      items: scoredDocs.slice(offset, end).map(([docId]) => documents[docId]),
      nextOffset: end < scoredDocs.length ? end : null,
    };
  },
};
