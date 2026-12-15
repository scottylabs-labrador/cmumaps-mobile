import {
  type GeoCoordinate,
  type PrinterCapability,
  printerCapabilities,
  printerCapabilityLabels,
} from "@cmumaps/common";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building,
  Copy,
  DoorClosed,
  Expand,
  Layers,
  LocateFixed,
  PaintBucket,
  Printer,
  ScanText,
  SquareKanban,
  type LucideIcon,
} from "lucide-react-native";
import { FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { useDebounce } from "use-debounce";
import { type SearchDocument, useNearbyRooms, useSearch } from "@/api/client";
import { useSearchPosition } from "@/hooks/useSearchPosition";
import {
  type CampusTarget,
  nearbyRoomWaypointToken,
  targetFromSearchDocument,
  targetWaypointToken,
} from "@/lib/campusTarget";
import { theme } from "@/theme";

/** Delay before a typed search query hits the network. */
const SEARCH_DEBOUNCE_MS = 300;
const capabilityInk = {
  selected: "#0a6b94",
  idle: theme.ink,
} as const;

const capabilityIcons = {
  blackAndWhite: SquareKanban,
  color: PaintBucket,
  tabloid: Expand,
  copyAndScan: ScanText,
  duplex: Copy,
} as const satisfies Record<PrinterCapability, LucideIcon>;

const resultKey = ({ type, id, floor }: SearchDocument) =>
  JSON.stringify([type, floor?.buildingCode, floor?.level, id]);
const capabilityChipClass = (selected: boolean) =>
  selected
    ? "h-[32px] flex-row items-center gap-[6px] rounded-[4px] bg-[#e7f5fa] px-[10px]"
    : "h-[32px] flex-row items-center gap-[6px] rounded-[4px] border border-line bg-paper px-[10px]";

const capabilityChipLabelClass = (selected: boolean) =>
  selected
    ? "font-inter-semibold text-[14px] leading-[20px] text-[#0a6b94]"
    : "font-inter-semibold text-[14px] leading-[20px] text-ink";

interface Props {
  query: string;
  userPosition?: GeoCoordinate | null;
  printerFilters: readonly PrinterCapability[] | null;
  onToggleCapability: (capability: PrinterCapability) => void;
  nearbyPosition?: GeoCoordinate | null;
  showYourLocation?: boolean;
  pickingWaypoint: boolean;
  onSelectTarget: (target: CampusTarget) => void;
  onPickWaypoint: (token: string) => void;
}

export const SearchResults = ({
  query,
  userPosition = null,
  printerFilters,
  onToggleCapability,
  nearbyPosition = null,
  showYourLocation = false,
  pickingWaypoint,
  onSelectTarget,
  onPickWaypoint,
}: Props) => {
  const queryClient = useQueryClient();
  const trimmed = query.trim();
  // Empty query uses delay 0 so clearing search does not linger.
  const [debouncedQuery] = useDebounce(trimmed, trimmed ? SEARCH_DEBOUNCE_MS : 0);
  const pendingSearch = trimmed.length > 0 && trimmed !== debouncedQuery;
  const position = useSearchPosition(debouncedQuery, userPosition);
  const results = useSearch(debouncedQuery, position, printerFilters);
  const nearbyRooms = useNearbyRooms(nearbyPosition);
  const showingNearby = !trimmed && nearbyPosition !== null;
  const documents = debouncedQuery
    ? results.data?.pages.flatMap((page) => page.items)
    : showingNearby && nearbyRooms.isSuccess
      ? nearbyRooms.data
      : undefined;

  if (!trimmed && !showYourLocation) return null;

  const browsingPrinters = printerFilters !== null;
  const hasRows = (documents?.length ?? 0) > 0;
  const showListChrome =
    hasRows || browsingPrinters || (!trimmed && (showYourLocation || showingNearby));
  const statusClassName = showListChrome ? "px-[16px] py-[14px]" : "px-[16px] py-[18px]";

  const loadNextPage = () => {
    if (debouncedQuery && results.hasNextPage && !results.isFetching) {
      void results.fetchNextPage({ cancelRefetch: false });
    }
  };

  return (
    <View className="max-h-full overflow-hidden rounded-[14px] bg-paper shadow-[0_4px_10px_#000000] [-rn-elevation:6] [-rn-shadow-opacity:0.14]">
      {browsingPrinters ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          className="shrink-0 border-b-hairline border-line"
          contentContainerClassName="flex-row gap-[8px] px-[16px] py-[8px]"
        >
          {printerCapabilities.map((capability) => {
            const selected = printerFilters.includes(capability);
            const Icon = capabilityIcons[capability];
            return (
              <Pressable
                key={capability}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => onToggleCapability(capability)}
                className={capabilityChipClass(selected)}
              >
                <Icon
                  size={20}
                  strokeWidth={1.9}
                  color={selected ? capabilityInk.selected : capabilityInk.idle}
                />
                <Text className={capabilityChipLabelClass(selected)}>
                  {printerCapabilityLabels[capability]}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      <FlatList
        key={debouncedQuery}
        className="grow-0"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName={showListChrome ? "py-[4px]" : undefined}
        data={documents}
        keyExtractor={resultKey}
        onEndReached={() => {
          if (!results.isFetchNextPageError) loadNextPage();
        }}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          showYourLocation && !browsingPrinters ? (
            <Pressable
              className={
                hasRows
                  ? "flex-row items-center gap-[12px] border-b-hairline border-b-[#eeeeee] px-[16px] py-[13px]"
                  : "flex-row items-center gap-[12px] px-[16px] py-[13px]"
              }
              onPress={() => onPickWaypoint("user")}
            >
              <View className="h-[22px] w-[22px] items-center justify-center">
                <LocateFixed strokeWidth={2} size={19} color={theme.brand} />
              </View>
              <Text className="text-[15px] font-inter-semibold text-brand" numberOfLines={1}>
                Your Location
              </Text>
            </Pressable>
          ) : undefined
        }
        renderItem={({ item: result, index }) => (
          <Pressable
            className={
              index === (documents?.length ?? 0) - 1
                ? "flex-row items-center gap-[12px] px-[16px] py-[13px]"
                : "flex-row items-center gap-[12px] border-b-hairline border-b-[#eeeeee] px-[16px] py-[13px]"
            }
            onPress={() => {
              if (showingNearby) {
                const token = nearbyRoomWaypointToken(result);
                if (token) onPickWaypoint(token);
                return;
              }
              const target = targetFromSearchDocument(result);
              if (!target) {
                return;
              }
              if (target.kind === "printer" && target.details) {
                queryClient.setQueryData(["printer", target.id], target.details);
              }
              if (pickingWaypoint) {
                const token = targetWaypointToken(target);
                if (token) {
                  onPickWaypoint(token);
                }
                return;
              }
              onSelectTarget(target);
            }}
          >
            <View className="h-[22px] w-[22px] items-center justify-center">
              {result.type === "building" ? (
                <Building strokeWidth={1.8} size={18} color={theme.muted} />
              ) : result.type === "floor" ? (
                <Layers strokeWidth={1.9} size={18} color={theme.muted} />
              ) : result.type === "printer" ? (
                <Printer strokeWidth={1.9} size={18} color={theme.muted} />
              ) : (
                <DoorClosed strokeWidth={1.8} size={18} color={theme.muted} />
              )}
            </View>
            <View className="flex-1 gap-[2px]">
              <Text className="text-[15px] font-inter-medium text-ink" numberOfLines={1}>
                {result.fullNameWithSpace}
              </Text>
              <Text
                className={
                  result.type === "building" && !(showingNearby && result.floor)
                    ? "font-sans text-[12px] uppercase text-muted"
                    : "font-sans text-[12px] capitalize text-muted"
                }
                numberOfLines={1}
              >
                {showingNearby && result.floor
                  ? `Floor ${result.floor.level}`
                  : result.type === "building"
                    ? result.id
                    : result.type}
              </Text>
            </View>
          </Pressable>
        )}
        ListFooterComponent={
          trimmed ? (
            <>
              {pendingSearch || results.isLoading ? (
                <View className={statusClassName}>
                  <Text
                    accessibilityLiveRegion="polite"
                    className="font-sans text-[12px] text-muted"
                  >
                    Searching...
                  </Text>
                </View>
              ) : null}
              {!pendingSearch && results.isError && !results.data ? (
                <View className={statusClassName}>
                  <Text className="font-sans text-[12px] text-muted">Search is unavailable.</Text>
                </View>
              ) : null}
              {!pendingSearch && results.isSuccess && documents?.length === 0 ? (
                <View className={statusClassName}>
                  <Text className="font-sans text-[12px] text-muted">
                    No places match that search.
                  </Text>
                </View>
              ) : null}
              {results.isFetchingNextPage ? (
                <View className="px-[16px] py-[14px]">
                  <Text
                    accessibilityLiveRegion="polite"
                    className="font-sans text-[12px] text-muted"
                  >
                    Loading more results…
                  </Text>
                </View>
              ) : null}
              {results.isFetchNextPageError && !results.isFetchingNextPage ? (
                <Pressable
                  accessibilityRole="button"
                  className="px-[16px] py-[14px]"
                  onPress={loadNextPage}
                >
                  <Text className="font-sans text-[12px] text-brand">
                    Couldn’t load more results. Retry
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : undefined
        }
      />
    </View>
  );
};
