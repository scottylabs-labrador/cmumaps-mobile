import type { GeoCoordinate } from "@cmumaps/common";
import { Building, DoorClosed, Layers, LocateFixed } from "lucide-react-native";
import { Dimensions, Pressable, ScrollView, Text, View } from "react-native";
import { useNearbyRooms, useSearch } from "@/api/client";

import {
  type CampusTarget,
  nearbyRoomWaypointToken,
  targetFromSearchDocument,
  targetWaypointToken,
} from "@/lib/campusTarget";
import { theme } from "@/theme";

const MAX_DROPDOWN_HEIGHT = Math.round(Dimensions.get("window").height * 0.5);

interface Props {
  query: string;
  nearbyPosition?: GeoCoordinate | null;
  showYourLocation?: boolean;
  pickingWaypoint: boolean;
  onSelectTarget: (target: CampusTarget) => void;
  onPickWaypoint: (token: string) => void;
}

export const SearchResults = ({
  query,
  nearbyPosition = null,
  showYourLocation = false,
  pickingWaypoint,
  onSelectTarget,
  onPickWaypoint,
}: Props) => {
  const results = useSearch(query);
  const trimmed = query.trim();
  const nearbyRooms = useNearbyRooms(nearbyPosition);
  const showingNearby = !trimmed && nearbyPosition !== null;
  const documents = trimmed
    ? results.data
    : showingNearby && nearbyRooms.isSuccess
      ? nearbyRooms.data
      : undefined;

  if (!trimmed && !showYourLocation) {
    return null;
  }

  return (
    // The dropdown cap depends on the runtime window height.
    <View
      className="overflow-hidden rounded-[14px] bg-paper shadow-[0_4px_10px_#000000] [-rn-elevation:6] [-rn-shadow-opacity:0.14]"
      style={{ maxHeight: MAX_DROPDOWN_HEIGHT }}
    >
      <ScrollView
        className="grow-0"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="py-[4px]"
      >
        {showYourLocation ? (
          <Pressable
            className="flex-row items-center gap-[12px] border-b-hairline border-b-[#eeeeee] px-[16px] py-[13px]"
            onPress={() => onPickWaypoint("user")}
          >
            <View className="h-[22px] w-[22px] items-center justify-center">
              <LocateFixed strokeWidth={2} size={19} color={theme.brand} />
            </View>
            <Text className="text-[15px] font-semibold text-brand" numberOfLines={1}>
              Your Location
            </Text>
          </Pressable>
        ) : null}
        {documents?.map((result) => (
          <Pressable
            key={`${result.type}-${result.id}`}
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
              <Text className="text-[15px] font-medium text-ink" numberOfLines={1}>
                {result.fullNameWithSpace}
              </Text>
              <Text className="text-[12px] capitalize text-muted" numberOfLines={1}>
                {showingNearby && result.floor
                  ? `Floor ${result.floor.level}`
                  : result.type === "building"
                    ? result.id
                    : result.type}
              </Text>
            </View>
          </Pressable>
        ))}
        {trimmed && results.isError ? (
          <View className="px-[16px] py-[14px]">
            <Text className="text-[12px] capitalize text-muted">Search is unavailable.</Text>
          </View>
        ) : null}
        {trimmed && results.isSuccess && (results.data?.length ?? 0) === 0 ? (
          <View className="px-[16px] py-[14px]">
            <Text className="text-[12px] capitalize text-muted">No places match that search.</Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
};
