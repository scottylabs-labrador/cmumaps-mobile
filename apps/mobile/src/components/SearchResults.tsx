import {
  type GeoCoordinate,
  type PrinterCapability,
  printerCapabilities,
  printerCapabilityLabels,
} from "@cmumaps/common";
import { useQueryClient } from "@tanstack/react-query";
import { Building, Check, DoorClosed, Layers, LocateFixed, Printer } from "lucide-react-native";
import { FlatList, Pressable, Text, View } from "react-native";
import { type SearchDocument, useNearbyRooms, useSearch } from "@/api/client";
import { useSearchPosition } from "@/hooks/useSearchPosition";

import {
  type CampusTarget,
  nearbyRoomWaypointToken,
  targetFromSearchDocument,
  targetWaypointToken,
} from "@/lib/campusTarget";
import { theme } from "@/theme";

const resultKey = ({ type, id, floor }: SearchDocument) =>
  JSON.stringify([type, floor?.buildingCode, floor?.level, id]);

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
  const position = useSearchPosition(trimmed, userPosition);
  const results = useSearch(trimmed, position, printerFilters);
  const nearbyRooms = useNearbyRooms(nearbyPosition);
  const showingNearby = !trimmed && nearbyPosition !== null;
  const documents = trimmed
    ? results.data?.pages.flatMap((page) => page.items)
    : showingNearby && nearbyRooms.isSuccess
      ? nearbyRooms.data
      : undefined;

  if (!trimmed && !showYourLocation) return null;

  const hasRows = (documents?.length ?? 0) > 0;
  const expand = hasRows || (!trimmed && (showYourLocation || showingNearby));

  const loadNextPage = () => {
    if (trimmed && results.hasNextPage && !results.isFetching) {
      void results.fetchNextPage({ cancelRefetch: false });
    }
  };

  return (
    <View
      className={
        expand
          ? "flex-1 overflow-hidden rounded-[14px] bg-paper shadow-[0_4px_10px_#000000] [-rn-elevation:6] [-rn-shadow-opacity:0.14]"
          : "overflow-hidden rounded-[14px] bg-paper shadow-[0_4px_10px_#000000] [-rn-elevation:6] [-rn-shadow-opacity:0.14]"
      }
    >
      <FlatList
        key={JSON.stringify([trimmed, printerFilters])}
        className={expand ? "flex-1" : undefined}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName={expand ? "grow py-[4px]" : undefined}
        data={documents}
        keyExtractor={resultKey}
        onEndReached={() => {
          if (!results.isFetchNextPageError) loadNextPage();
        }}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          <>
            {printerFilters !== null ? (
              <View className="flex-row flex-wrap gap-x-[14px] gap-y-[4px] border-b-hairline border-line px-[16px] py-[8px]">
                {printerCapabilities.map((capability) => {
                  const checked = printerFilters.includes(capability);
                  return (
                    <Pressable
                      key={capability}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => onToggleCapability(capability)}
                      className="min-h-[32px] flex-row items-center gap-[6px]"
                    >
                      <View className="h-[17px] w-[17px] items-center justify-center rounded-[3px] border border-line">
                        {checked ? <Check size={14} color={theme.brandDark} /> : null}
                      </View>
                      <Text className="font-sans text-[13px] text-ink">
                        {printerCapabilityLabels[capability]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {showYourLocation && printerFilters === null ? (
              <Pressable
                className="flex-row items-center gap-[12px] border-b-hairline border-b-[#eeeeee] px-[16px] py-[13px]"
                onPress={() => onPickWaypoint("user")}
              >
                <View className="h-[22px] w-[22px] items-center justify-center">
                  <LocateFixed strokeWidth={2} size={19} color={theme.brand} />
                </View>
                <Text className="text-[15px] font-inter-semibold text-brand" numberOfLines={1}>
                  Your Location
                </Text>
              </Pressable>
            ) : null}
          </>
        }
        renderItem={({ item: result }) => (
          <Pressable
            className="flex-row items-center gap-[12px] border-b-hairline border-b-[#eeeeee] px-[16px] py-[13px]"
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
              {results.isLoading ? (
                <View className={expand ? "px-[16px] py-[14px]" : "px-[16px] py-[18px]"}>
                  <Text
                    accessibilityLiveRegion="polite"
                    className="font-sans text-[12px] text-muted"
                  >
                    Searching...
                  </Text>
                </View>
              ) : null}
              {results.isError && !results.data ? (
                <View className={expand ? "px-[16px] py-[14px]" : "px-[16px] py-[18px]"}>
                  <Text className="font-sans text-[12px] text-muted">Search is unavailable.</Text>
                </View>
              ) : null}
              {results.isSuccess && documents?.length === 0 ? (
                <View className={expand ? "px-[16px] py-[14px]" : "px-[16px] py-[18px]"}>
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
