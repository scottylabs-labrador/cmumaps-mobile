import {
  dist,
  type EateryAvailability,
  type GeoCoordinate,
  type PrinterCapability,
} from "@cmumaps/common";
import { compareEateryAvailability, eateryAvailability } from "../utils/search/eateries.ts";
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
  /** Food Scope: only Eateries are eligible, ordered by availability. */
  foodOnly?: boolean;
  /** Food Scope evaluation time in Unix milliseconds. Defaults to the current time. */
  now?: number;
}

// Eateries are indexed with everything else, so they score by the same BM25 corpus statistics.
// They are returned only in Food Scope: Rooms already carry most Eatery names, and older apps
// cannot render the Eatery document type.
function matchesScope(doc: Document, filters?: SearchFilters) {
  if (doc.type === "eatery") return filters?.foodOnly === true;
  if (filters?.foodOnly) return false;
  return matchesPrinterScope(doc, filters);
}

function matchesPrinterScope(doc: Document, filters?: SearchFilters) {
  if (!filters?.printerOnly) return true;
  const printer = doc.printer;
  if (!printer) return false;
  return filters.capabilities.every((key) => printer.capabilities[key]);
}

async function scoreSearch(query: string, lat?: number, lon?: number, filters?: SearchFilters) {
  const { index, documents, avgDl } = await getOrBuildSearchContext();

  const queryTerms = parseQuery(query);
  const coordinates =
    lat !== undefined && lon !== undefined ? { latitude: lat, longitude: lon } : undefined;
  const pos = coordinates && isValidSearchPosition(coordinates) ? coordinates : undefined;
  // Bare "printer" outside Printer Scope: seed every printer and sort by distance.
  const nearbyPrinters =
    Boolean(pos) &&
    !filters?.printerOnly &&
    !filters?.foodOnly &&
    /^(printer|printers|printing)$/iu.test(query.trim());

  const numDocs = Object.keys(documents).length;
  const overallScores = new Map<string, number>();
  if (nearbyPrinters) {
    for (const [docId, { printer }] of Object.entries(documents)) {
      if (printer) overallScores.set(docId, 0);
    }
  }
  // An empty Food Scope query browses every Eatery. Typed text only includes BM25 matches.
  if (filters?.foodOnly && query.trim() === "") {
    for (const [docId, doc] of Object.entries(documents)) {
      if (doc.type === "eatery") overallScores.set(docId, 0);
    }
  }

  for (const word of queryTerms) {
    const relDocs = index[word];
    if (!relDocs || relDocs.length === 0) {
      continue;
    }

    const docFreq = relDocs.length;
    for (const [docId, termFreq] of relDocs) {
      const doc = documents[docId];
      if (!doc || !matchesScope(doc, filters)) continue;

      const score = BM25Term(termFreq, doc.numTerms, docFreq, numDocs, avgDl);
      overallScores.set(docId, (overallScores.get(docId) ?? 0) + score);
    }
  }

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
  if (nearbyPrinters && pos) {
    for (const [id] of scoredDocs) {
      const printer = documents[id]?.printer;
      if (printer) printerDistances.set(id, dist(pos, printer.labelPosition));
    }
  }
  // One evaluation time for the whole result list, so every Eatery is judged at the same instant.
  const evaluatedAt = filters?.now ?? Date.now();
  const availability = new Map<string, EateryAvailability>();
  if (filters?.foodOnly) {
    for (const [id] of scoredDocs) {
      const eatery = documents[id]?.eatery;
      if (eatery) availability.set(id, eateryAvailability(eatery, evaluatedAt));
    }
  }
  const compare = ([a, scoreA]: [string, number], [b, scoreB]: [string, number]) => {
    const availabilityA = availability.get(a);
    const availabilityB = availability.get(b);
    if (availabilityA && availabilityB) {
      const byAvailability = compareEateryAvailability(availabilityA, availabilityB);
      if (byAvailability) return byAvailability;
    }
    const distanceA = printerDistances.get(a);
    const distanceB = printerDistances.get(b);
    if (distanceA !== undefined || distanceB !== undefined) {
      if (distanceA === undefined) return 1;
      if (distanceB === undefined) return -1;
      if (distanceA !== distanceB) return distanceA - distanceB;
    }
    return scoreB - scoreA;
  };
  return { documents, scoredDocs, compare, availability, evaluatedAt };
}

function withAvailability(doc: Document, availability: EateryAvailability | undefined): Document {
  // Documents are shared cache entries, so scoped results carry a copy.
  return doc.eatery && availability ? { ...doc, eatery: { ...doc.eatery, availability } } : doc;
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

  async searchPage(
    query: string,
    offset: number,
    limit: number,
    lat?: number,
    lon?: number,
    filters?: SearchFilters,
  ) {
    const { documents, scoredDocs, compare, availability, evaluatedAt } = await scoreSearch(
      query,
      lat,
      lon,
      filters,
    );
    const end = offset + limit;
    // Break score ties by the unique index key so a tie cannot shift a page boundary.
    scoredDocs.sort((a, b) => compare(a, b) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return {
      items: scoredDocs
        .slice(offset, end)
        .map(([docId]) => withAvailability(documents[docId], availability.get(docId))),
      nextOffset: end < scoredDocs.length ? end : null,
      // Food Scope clients send this back as `at` so later pages use the same time.
      ...(filters?.foodOnly ? { evaluatedAt } : {}),
    };
  },
};
