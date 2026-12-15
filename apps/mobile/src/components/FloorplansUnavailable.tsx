import { FileX } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Region } from "react-native-maps";
import { theme } from "@/theme";

export const FloorplansUnavailable = ({ region }: { region: Region | null }) => {
  const [tooltipRegion, setTooltipRegion] = useState<Region | null>(null);
  const expanded = region !== null && tooltipRegion === region;

  return (
    <View className="left-[-25px] flex-row items-center gap-[10px]">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Floorplans Unavailable"
        accessibilityState={{ expanded }}
        onPress={() => setTooltipRegion(expanded ? null : region)}
        className="h-[46px] w-[46px] items-center justify-center rounded-[23px] bg-unavailable-surface shadow-[0_4px_8px_#000000] [-rn-shadow-opacity:0.2] [-rn-elevation:6]"
      >
        <FileX size={24} color={theme["unavailable-ink"]} strokeWidth={1.9} />
      </Pressable>
      {expanded ? (
        <View className="rounded-[10px] bg-unavailable-surface px-[12px] py-[10px] shadow-[0_4px_8px_#000000] [-rn-shadow-opacity:0.12] [-rn-elevation:6]">
          <Text className="font-inter-semibold text-[14px] text-unavailable-ink">
            Floorplans Unavailable
          </Text>
        </View>
      ) : null}
    </View>
  );
};
