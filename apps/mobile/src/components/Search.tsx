import type { GeoCoordinate, PrinterCapability } from "@cmumaps/common";
import { Pressable, View } from "react-native";
import type { CampusTarget } from "@/lib/campusTarget";
import { PrinterSearchResults } from "./PrinterSearchResults";
import { PrinterTag, ShuttleTag } from "./PrinterTag";
import { SearchBar } from "./SearchBar";
import { SearchResults } from "./SearchResults";

interface SearchProps {
  top: number;
  /** When false, only the results layer is shown (e.g. under NavHeader). */
  showBar: boolean;
  query: string;
  /** Shown in the bar when not focused and query is empty (selected place title). */
  idleValue?: string;
  focused: boolean;
  showResults: boolean;
  showTags: boolean;
  browsingPrinters: boolean;
  printerFilters: readonly PrinterCapability[] | null;
  userPosition?: GeoCoordinate | null;
  nearbyPosition?: GeoCoordinate | null;
  showYourLocation?: boolean;
  pickingWaypoint: boolean;
  onFocus: () => void;
  onBlur: () => void;
  onChangeQuery: (value: string) => void;
  onClearBar: () => void;
  onBack: () => void;
  clearAccessibilityLabel?: string;
  onDismissResults: () => void;
  onPressPrinterTag: () => void;
  onPressShuttleTag?: () => void;
  onToggleCapability: (capability: PrinterCapability) => void;
  onSelectTarget: (target: CampusTarget) => void;
  onPickWaypoint: (token: string) => void;
}

/**
 * Map search chrome: SearchBar plus the results dropdown (and printer tag).
 * Matches the Figma Search screens where the bar and results are siblings.
 */
export const Search = ({
  top,
  showBar,
  query,
  idleValue = "",
  focused,
  showResults,
  showTags,
  browsingPrinters,
  printerFilters,
  userPosition = null,
  nearbyPosition = null,
  showYourLocation = false,
  pickingWaypoint,
  onFocus,
  onBlur,
  onChangeQuery,
  onClearBar,
  onBack,
  clearAccessibilityLabel,
  onDismissResults,
  onPressPrinterTag,
  onPressShuttleTag,
  onToggleCapability,
  onSelectTarget,
  onPickWaypoint,
}: SearchProps) => {
  // While results are open, keep the typed query (including empty) instead of the idle title.
  const barValue = focused || query.length > 0 || showResults ? query : idleValue;
  const resultsTop = showBar ? top + 56 : top + 158;

  return (
    <>
      {showBar ? (
        <View className="absolute left-[16px] right-[16px] z-[20]" style={{ top }}>
          <SearchBar
            value={barValue}
            focused={focused}
            showBack={browsingPrinters}
            onFocus={onFocus}
            onBlur={onBlur}
            onChangeText={onChangeQuery}
            onClear={onClearBar}
            onBack={onBack}
            clearAccessibilityLabel={clearAccessibilityLabel}
          />
        </View>
      ) : null}

      {showResults || showTags ? (
        <View className="absolute inset-0 z-[18]" pointerEvents="box-none">
          {showResults ? (
            <Pressable className="absolute inset-0" onPress={onDismissResults} />
          ) : null}
          <View
            className="absolute left-[16px] right-[16px] flex-col gap-[8px]"
            style={{
              top: resultsTop,
              bottom: showResults ? 8 : undefined,
            }}
            pointerEvents="box-none"
          >
            <View
              className="absolute left-0 right-0 top-0 flex-row gap-[8px]"
              pointerEvents="box-none"
            >
              <PrinterTag visible={showTags} onPress={onPressPrinterTag} />
              {onPressShuttleTag ? (
                <ShuttleTag visible={showTags} onPress={onPressShuttleTag} />
              ) : null}
            </View>
            {showResults ? (
              browsingPrinters && printerFilters !== null ? (
                <PrinterSearchResults
                  query={query}
                  userPosition={userPosition}
                  filters={printerFilters}
                  onToggleCapability={onToggleCapability}
                  pickingWaypoint={pickingWaypoint}
                  onPickWaypoint={onPickWaypoint}
                  onSelectTarget={onSelectTarget}
                />
              ) : (
                <SearchResults
                  query={query}
                  userPosition={userPosition}
                  nearbyPosition={nearbyPosition}
                  showYourLocation={showYourLocation}
                  pickingWaypoint={pickingWaypoint}
                  onPickWaypoint={onPickWaypoint}
                  onSelectTarget={onSelectTarget}
                />
              )
            ) : null}
          </View>
        </View>
      ) : null}
    </>
  );
};
