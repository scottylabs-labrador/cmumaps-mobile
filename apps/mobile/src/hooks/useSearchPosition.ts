import type { GeoCoordinate } from "@cmumaps/common";
import { useState } from "react";

// Offset pages must keep the same ranking even as the location watch updates.
export function useSearchPosition(query: string, position: GeoCoordinate | null) {
  const [snapshot, setSnapshot] = useState({ query, position });
  if (snapshot.query !== query || (query && !snapshot.position && position)) {
    setSnapshot({ query, position });
    return position;
  }
  return snapshot.position;
}
