import type { GeoCoordinate } from "@cmumaps/common";
import { View } from "react-native";
import type { CampusTarget } from "@/lib/campusTarget";
import { SearchResultsList, searchResultsCardClassName } from "./SearchResultsList";

interface Props {
  query: string;
  userPosition?: GeoCoordinate | null;
  nearbyPosition?: GeoCoordinate | null;
  showYourLocation?: boolean;
  pickingWaypoint: boolean;
  onSelectTarget: (target: CampusTarget) => void;
  onPickWaypoint: (token: string) => void;
}

export const SearchResults = ({
  query,
  userPosition = null,
  nearbyPosition = null,
  showYourLocation = false,
  pickingWaypoint,
  onSelectTarget,
  onPickWaypoint,
}: Props) => {
  if (!query.trim() && !showYourLocation) return null;

  return (
    <View className={searchResultsCardClassName}>
      <SearchResultsList
        query={query}
        userPosition={userPosition}
        nearbyPosition={nearbyPosition}
        showYourLocation={showYourLocation}
        pickingWaypoint={pickingWaypoint}
        onSelectTarget={onSelectTarget}
        onPickWaypoint={onPickWaypoint}
      />
    </View>
  );
};
