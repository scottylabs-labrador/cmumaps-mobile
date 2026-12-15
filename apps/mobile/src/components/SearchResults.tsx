import type { GeoCoordinate } from "@cmumaps/common";
import { Building, DoorClosed, Layers, LocateFixed } from "lucide-react-native";
import { Dimensions, FlatList, Pressable, Text, View } from "react-native";
import { type SearchDocument, useNearbyRooms, useSearch } from "@/api/client";
import { useSearchPosition } from "@/hooks/useSearchPosition";

import {
  type CampusTarget,
  nearbyRoomWaypointToken,
  targetFromSearchDocument,
  targetWaypointToken,
} from "@/lib/campusTarget";
import { theme } from "@/theme";

const MAX_DROPDOWN_HEIGHT = Math.round(Dimensions.get("window").height * 0.5);

const resultKey = ({ type, id, floor }: SearchDocument) =>
  JSON.stringify([type, floor?.buildingCode, floor?.level, id]);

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
  const trimmed = query.trim();
  const position = useSearchPosition(trimmed, userPosition);
  const results = useSearch(trimmed, position);
  const nearbyRooms = useNearbyRooms(nearbyPosition);
  const showingNearby = !trimmed && nearbyPosition !== null;
  const documents = trimmed
    ? results.data?.pages.flatMap((page) => page.items)
    : showingNearby && nearbyRooms.isSuccess
      ? nearbyRooms.data
      : undefined;

  if (!trimmed && !showYourLocation) {
    return null;
  }

  const loadNextPage = () => {
    if (trimmed && results.hasNextPage && !results.isFetching) {
      void results.fetchNextPage({ cancelRefetch: false });
    }
  };

  return (
    // The dropdown cap depends on the runtime window height.
    <View
      className="overflow-hidden rounded-[14px] bg-paper shadow-[0_4px_10px_#000000] [-rn-elevation:6] [-rn-shadow-opacity:0.14]"
      style={{ maxHeight: MAX_DROPDOWN_HEIGHT }}
    >
      <FlatList
        key={trimmed}
        className="grow-0"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="py-[4px]"
        data={documents}
        keyExtractor={resultKey}
        onEndReached={() => {
          if (!results.isFetchNextPageError) loadNextPage();
        }}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          showYourLocation ? (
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
          ) : undefined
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
              ) : (
                <DoorClosed strokeWidth={1.8} size={18} color={theme.muted} />
              )}
            </View>
            <View className="flex-1 gap-[2px]">
              <Text className="text-[15px] font-inter-medium text-ink" numberOfLines={1}>
                {result.fullNameWithSpace}
              </Text>
              <Text className="font-sans text-[12px] capitalize text-muted" numberOfLines={1}>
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
                <View className="px-[16px] py-[14px]">
                  <Text
                    accessibilityLiveRegion="polite"
                    className="font-sans text-[12px] text-muted"
                  >
                    Searching...
                  </Text>
                </View>
              ) : null}
              {results.isError && !results.data ? (
                <View className="px-[16px] py-[14px]">
                  <Text className="font-sans text-[12px] capitalize text-muted">
                    Search is unavailable.
                  </Text>
                </View>
              ) : null}
              {results.isSuccess && documents?.length === 0 ? (
                <View className="px-[16px] py-[14px]">
                  <Text className="font-sans text-[12px] capitalize text-muted">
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
