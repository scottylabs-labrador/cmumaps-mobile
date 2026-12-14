import { Clock, LogOut, Plus, Settings } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Image, Pressable, Text, View } from "react-native";

import type { DistanceUnitPreference } from "@/lib/distance";
import { theme } from "@/theme";

const DIAL_STEP = 62;
const DIAL_BUTTON =
  "h-[48px] w-[48px] items-center justify-center rounded-full shadow-[1px_3px_5px_#000000] [-rn-shadow-opacity:0.25] [-rn-elevation:6]";
const DISTANCE_OPTIONS = [
  { unit: "feet", label: "Feet" },
  { unit: "meters", label: "Meters" },
] as const;

interface AccountDialProps {
  state: "closed" | "open" | "settings";
  onToggle: () => void;
  onSettings: () => void;
  onAbout: () => void;
}

export const AccountDial = ({ state, onToggle, onSettings, onAbout }: AccountDialProps) => {
  const open = state !== "closed";
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [open, progress]);

  const authOffset = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -DIAL_STEP],
  });
  const aboutOffset = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -DIAL_STEP * 2],
  });
  const itemOpacity = progress.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0, 0, 1],
  });
  const triggerRotate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "45deg"],
  });
  // Keep live Animated values in style; classes describe only the static layout.
  return (
    <View className="h-[172px] w-[48px] items-center justify-end" pointerEvents="box-none">
      <Animated.View
        className="absolute bottom-0 left-0 right-0"
        style={{ opacity: itemOpacity, transform: [{ translateY: aboutOffset }] }}
        pointerEvents={open ? "auto" : "none"}
        importantForAccessibility={open ? "auto" : "no-hide-descendants"}
        accessibilityElementsHidden={!open}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="About"
          onPress={onAbout}
          className="h-[48px] w-[48px] items-center justify-center overflow-hidden rounded-[24px] bg-transparent"
        >
          <Image
            source={require("../../assets/icons/plus_button_menu/question-mark.png")}
            className="h-[48px] w-[48px]"
          />
        </Pressable>
      </Animated.View>
      <Animated.View
        className="absolute bottom-0 left-0 right-0"
        style={{ opacity: itemOpacity, transform: [{ translateY: authOffset }] }}
        pointerEvents={open ? "auto" : "none"}
        importantForAccessibility={open ? "auto" : "no-hide-descendants"}
        accessibilityElementsHidden={!open}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          accessibilityState={{ selected: state === "settings" }}
          onPress={onSettings}
          className={`${DIAL_BUTTON} ${state === "settings" ? "bg-brand" : "bg-dialSecondary"}`}
        >
          <Settings strokeWidth={2} size={24} color={theme.paper} />
        </Pressable>
      </Animated.View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? "Close menu" : "Open menu"}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        className={`${DIAL_BUTTON} ${state === "settings" ? "bg-dialSecondary" : "bg-brand"}`}
      >
        <Animated.View style={{ transform: [{ rotate: triggerRotate }] }}>
          <Plus strokeWidth={2.4} size={24} color={theme.paper} />
        </Animated.View>
      </Pressable>
    </View>
  );
};

interface SettingsCardProps {
  name?: string | null;
  email?: string | null;
  distanceUnit: DistanceUnitPreference;
  onDistanceUnitChange: (unit: DistanceUnitPreference) => void;
  onSignOut: () => void;
}

export const SettingsCard = ({
  name,
  email,
  distanceUnit,
  onDistanceUnitChange,
  onSignOut,
}: SettingsCardProps) => (
  <View
    pointerEvents="box-none"
    className="absolute inset-0 z-[25] items-center justify-center px-[24px]"
  >
    <View className="w-full max-w-[350px] rounded-[12px] bg-paper px-[16px] pb-[12px] pt-[20px] shadow-[0_2px_6px_#000000] [-rn-shadow-opacity:0.2] [-rn-elevation:8]">
      <View className="flex-row items-center gap-[20px]">
        <View className="h-[48px] w-[48px] items-center justify-center rounded-full bg-ink">
          <Clock strokeWidth={2} size={24} color={theme.paper} />
        </View>
        <View className="flex-1 gap-[2px]">
          <Text className="text-[20px] font-inter-medium leading-[28px] text-ink" numberOfLines={1}>
            {name || "CMU Account"}
          </Text>
          {email ? (
            <Text
              className="text-[12px] font-inter-medium leading-[16px] text-muted"
              numberOfLines={1}
            >
              {email}
            </Text>
          ) : null}
        </View>
      </View>
      <View className="my-[12px] h-px bg-line" />
      <View
        className="flex-row items-center justify-between gap-[8px]"
        accessibilityRole="radiogroup"
        accessibilityLabel="Distance units"
      >
        <Text className="shrink text-[16px] font-inter-medium text-ink">Distance units</Text>
        <View className="min-h-[44px] flex-row items-center gap-[6px]">
          {DISTANCE_OPTIONS.map(({ unit, label }) => {
            const selected = distanceUnit === unit;
            return (
              <Pressable
                key={unit}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => onDistanceUnitChange(unit)}
                className={`min-h-[44px] items-center justify-center rounded-[8px] border px-[10px] py-[4px] ${selected ? "border-brandDark bg-brandDark" : "border-line bg-canvas"}`}
              >
                <Text
                  className={`text-[14px] font-inter-medium ${selected ? "text-white" : "text-ink"}`}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View className="my-[8px] h-px bg-line" />
      <Pressable
        accessibilityRole="button"
        className="min-h-[44px] flex-row items-center gap-[12px] px-[10px]"
        onPress={onSignOut}
      >
        <LogOut strokeWidth={2} size={22} color={theme.ink} />
        <Text className="text-[16px] font-inter-medium text-ink">Sign out</Text>
      </Pressable>
    </View>
  </View>
);
