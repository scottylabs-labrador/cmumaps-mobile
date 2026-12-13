import { LogOut, Plus, UserRound } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Image, Modal, Pressable, Text, View } from "react-native";

import type { DistanceUnitPreference } from "@/lib/distance";
import { theme } from "@/theme";

const DIAL_STEP = 62;
const DISTANCE_OPTIONS = [
  { unit: "feet", label: "Feet" },
  { unit: "meters", label: "Meters" },
] as const;

interface AccountDialProps {
  open: boolean;
  onToggle: () => void;
  onAccount: () => void;
  onAbout: () => void;
}

export const AccountDial = ({ open, onToggle, onAccount, onAbout }: AccountDialProps) => {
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
    <View className="h-[48px] w-[48px] items-center justify-end" pointerEvents="box-none">
      <Animated.View
        className="absolute left-0 right-0 top-0"
        style={{ opacity: itemOpacity, transform: [{ translateY: aboutOffset }] }}
        pointerEvents={open ? "auto" : "none"}
      >
        <Pressable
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
        className="absolute left-0 right-0 top-0"
        style={{ opacity: itemOpacity, transform: [{ translateY: authOffset }] }}
        pointerEvents={open ? "auto" : "none"}
      >
        <Pressable
          accessibilityLabel="Account"
          onPress={onAccount}
          className="h-[48px] w-[48px] items-center justify-center rounded-[24px] bg-dialSecondary shadow-[0_4px_8px_#000000] [-rn-shadow-opacity:0.22] [-rn-elevation:6]"
        >
          <UserRound strokeWidth={1.9} size={22} color="#ffffff" />
        </Pressable>
      </Animated.View>
      <Pressable
        accessibilityLabel={open ? "Close menu" : "Open menu"}
        onPress={onToggle}
        className="h-[48px] w-[48px] items-center justify-center rounded-[24px] bg-brand shadow-[0_4px_8px_#000000] [-rn-shadow-opacity:0.22] [-rn-elevation:6]"
      >
        <Animated.View style={{ transform: [{ rotate: triggerRotate }] }}>
          <Plus strokeWidth={2.4} size={24} color="#ffffff" />
        </Animated.View>
      </Pressable>
    </View>
  );
};

interface AccountModalProps {
  visible: boolean;
  name?: string | null;
  email?: string | null;
  distanceUnit: DistanceUnitPreference;
  onDistanceUnitChange: (unit: DistanceUnitPreference) => void;
  onSignOut: () => void;
  onDismiss: () => void;
}

export const AccountCardModal = ({
  visible,
  name,
  email,
  distanceUnit,
  onDistanceUnitChange,
  onSignOut,
  onDismiss,
}: AccountModalProps) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
    <Pressable
      className="flex-1 items-center justify-center bg-black/[0.36] p-[24px]"
      onPress={onDismiss}
    >
      <Pressable
        className="w-full max-w-[332px] rounded-[18px] bg-paper p-[20px] shadow-[0_8px_16px_#000000] [-rn-shadow-opacity:0.18] [-rn-elevation:8]"
        onPress={(event) => event.stopPropagation()}
      >
        <View className="gap-[2px]">
          <Text className="text-[21px] font-inter-semibold leading-[26px] text-ink">
            {name || "CMU Account"}
          </Text>
          {email ? (
            <Text className="font-sans text-[14px] leading-[19px] text-muted" numberOfLines={1}>
              {email}
            </Text>
          ) : null}
        </View>
        <View className="my-[14px] h-[1px] bg-[#ebebeb]" />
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
                  hitSlop={{ top: 6, bottom: 6 }}
                  onPress={() => onDistanceUnitChange(unit)}
                  className={`min-h-[32px] items-center justify-center rounded-[8px] border px-[10px] py-[4px] ${selected ? "border-brand bg-brand" : "border-[#ebebeb]"}`}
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
        <View className="my-[14px] h-[1px] bg-[#ebebeb]" />
        <Pressable className="flex-row items-center gap-[10px] py-[4px]" onPress={onSignOut}>
          <LogOut strokeWidth={1.9} size={19} color={theme.ink} />
          <Text className="text-[16px] font-inter-medium text-ink">Sign out</Text>
        </Pressable>
      </Pressable>
    </Pressable>
  </Modal>
);
