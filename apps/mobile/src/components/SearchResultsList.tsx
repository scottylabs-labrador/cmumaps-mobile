import { type GeoCoordinate, type PrinterCapability } from "@cmumaps/common";
import { useQueryClient } from "@tanstack/react-query";
import { Building, DoorClosed, Layers, LocateFixed, Printer } from "lucide-react-native";
import { FlatList, Pressable, Text, View } from "react-native";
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

const resultKey = ({ type, id, floor }: SearchDocument) =>
  JSON.stringify([type, floor?.buildingCode, floor?.level, id]);

export interface SearchResultsListProps {
  query: string;
  userPosition?: GeoCoordinate | null;
  printerFilters?: readonly PrinterCapability[] | null;
  /** Keep compact list padding even when there are no rows yet (e.g. printer browse). */
  keepChrome?: boolean;
  nearbyPosition?: GeoCoordinate | null;
  showYourLocation?: boolean;
  pickingWaypoint: boolean;
  onSelectTarget: (target: CampusTarget) => void;
  onPickWaypoint: (token: string) => void;
}

export const SearchResultsList = ({
  query,
  userPosition = null,
  printerFilters = null,
  keepChrome = false,
  nearbyPosition = null,
  showYourLocation = false,
  pickingWaypoint,
  onSelectTarget,
  onPickWaypoint,
}: SearchResultsListProps) => {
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

  const hasRows = (documents?.length ?? 0) > 0;
  const showListChrome = hasRows || keepChrome || (!trimmed && (showYourLocation || showingNearby));
  const statusClassName = showListChrome ? "px-[16px] py-[14px]" : "px-[16px] py-[18px]";

  const loadNextPage = () => {
    if (debouncedQuery && results.hasNextPage && !results.isFetching) {
      void results.fetchNextPage({ cancelRefetch: false });
    }
  };

  return (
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
        showYourLocation ? (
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
                <Text accessibilityLiveRegion="polite" className="font-sans text-[12px] text-muted">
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
                <Text accessibilityLiveRegion="polite" className="font-sans text-[12px] text-muted">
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
  );
};

export const searchResultsCardClassName =
  "max-h-full overflow-hidden rounded-[14px] bg-paper shadow-[0_4px_10px_#000000] [-rn-elevation:6] [-rn-shadow-opacity:0.14]";
