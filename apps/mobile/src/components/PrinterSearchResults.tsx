import { type GeoCoordinate, type PrinterCapability, printerCapabilities } from "@cmumaps/common";
import { ScrollView, View } from "react-native";
import type { CampusTarget } from "@/lib/campusTarget";
import { PrinterCapabilityChip } from "./PrinterCapabilityChip";
import { SearchResultsList, searchResultsCardClassName } from "./SearchResultsList";

interface Props {
  query: string;
  userPosition?: GeoCoordinate | null;
  filters: readonly PrinterCapability[];
  onToggleCapability: (capability: PrinterCapability) => void;
  pickingWaypoint: boolean;
  onSelectTarget: (target: CampusTarget) => void;
  onPickWaypoint: (token: string) => void;
}

/** Empty bar still seeds the printer list while Printer Scope is active. */
export const printerScopeQuery = (query: string) => query.trim() || "printer";

const CapabilityFilters = ({
  filters,
  onToggleCapability,
}: {
  filters: readonly PrinterCapability[];
  onToggleCapability: (capability: PrinterCapability) => void;
}) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    keyboardShouldPersistTaps="handled"
    className="shrink-0 border-b-hairline border-line"
    contentContainerClassName="flex-row gap-[8px] px-[16px] py-[8px]"
  >
    {printerCapabilities.map((capability) => {
      const selected = filters.includes(capability);
      return (
        <PrinterCapabilityChip
          key={capability}
          capability={capability}
          selected={selected}
          onPress={() => onToggleCapability(capability)}
        />
      );
    })}
  </ScrollView>
);

export const PrinterSearchResults = ({
  query,
  userPosition = null,
  filters,
  onToggleCapability,
  pickingWaypoint,
  onSelectTarget,
  onPickWaypoint,
}: Props) => (
  <View className={searchResultsCardClassName}>
    <CapabilityFilters filters={filters} onToggleCapability={onToggleCapability} />
    <SearchResultsList
      query={printerScopeQuery(query)}
      userPosition={userPosition}
      printerFilters={filters}
      keepChrome
      pickingWaypoint={pickingWaypoint}
      onSelectTarget={onSelectTarget}
      onPickWaypoint={onPickWaypoint}
    />
  </View>
);
