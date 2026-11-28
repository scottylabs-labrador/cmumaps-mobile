import { ArrowRight, DoorClosed, Share } from "lucide-react-native";
import { useEffect, useState } from "react";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  cancelAnimation,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Image, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { locationImage } from "@/lib/locationImage";
import { type CampusTarget, targetBuildingCode } from "@/lib/campusTarget";
import type { SheetState } from "@/store";
import { theme } from "@/theme";

interface Props {
  target: CampusTarget;
  title: string;
  subtitle: string;
  roomType?: string;
  sheet: SheetState;
  top: number;
  onChange: (sheet: SheetState) => void;
  onClose: () => void;
  onDirections: () => void;
  onShare: () => void;
}

export const PlaceSheet = ({
  target,
  title,
  subtitle,
  roomType,
  sheet,
  top,
  onChange,
  onClose,
  onDirections,
  onShare,
}: Props) => {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [measured, setMeasured] = useState({ collapsed: 160, default: 360 });
  const expanded = Math.max(1, windowHeight - top);
  const heights = {
    collapsed: Math.min(measured.collapsed, expanded - 2),
    default: Math.min(Math.max(measured.default, measured.collapsed + 48), expanded - 1),
    expanded,
  };
  const states = ["collapsed", "default", "expanded"] as const;
  const index = states.indexOf(sheet);
  const height = useSharedValue(heights[sheet]);
  const startHeight = useSharedValue(heights[sheet]);
  const dragging = useSharedValue(false);
  const photo = locationImage(
    targetBuildingCode(target),
    target.kind === "room" ? target.roomName : undefined,
  );
  useEffect(() => {
    if (!dragging.value) {
      height.value = withSpring(heights[sheet], {
        damping: 36,
        stiffness: 260,
        overshootClamping: true,
      });
    }
  }, [height, dragging, sheet, heights.collapsed, heights.default, heights.expanded]);
  const pan = usePanGesture({
    activeOffsetY: [-6, 6],
    failOffsetX: [-20, 20],
    onActivate: () => {
      "worklet";
      cancelAnimation(height);
      dragging.value = true;
      startHeight.value = height.value;
    },
    onUpdate: (event) => {
      "worklet";
      height.value = Math.max(
        0,
        Math.min(heights.expanded, startHeight.value - event.translationY),
      );
    },
    onDeactivate: (event) => {
      "worklet";
      dragging.value = false;
      const released = startHeight.value - event.translationY;
      if (
        !event.canceled &&
        (released < heights.collapsed - 40 ||
          (index === 0 && event.velocityY > 650 && released < heights.collapsed + 48))
      ) {
        height.value = withTiming(0, { duration: 180 }, (finished) => {
          if (finished) scheduleOnRN(onClose);
        });
        return;
      }
      const projected = event.canceled
        ? heights[sheet]
        : released - Math.max(-2500, Math.min(2500, event.velocityY)) * 0.18;
      const points = [heights.collapsed, heights.default, heights.expanded];
      let nearest = 0;
      for (let i = 1; i < points.length; i++) {
        if (Math.abs(points[i]! - projected) < Math.abs(points[nearest]! - projected)) nearest = i;
      }
      height.value = withSpring(points[nearest]!, {
        damping: 36,
        stiffness: 260,
        overshootClamping: true,
        velocity: -event.velocityY,
      });
      scheduleOnRN(onChange, states[nearest]!);
    },
  });
  // UI-thread animation values and safe-area measurements remain runtime styles.
  const sheetStyle = useAnimatedStyle(() => ({
    height: height.value,
  }));
  const heroStyle = useAnimatedStyle(() => ({
    height: interpolate(
      height.value,
      [heights.collapsed, heights.default],
      [0, 184],
      Extrapolation.CLAMP,
    ),
    opacity: interpolate(
      height.value,
      [heights.collapsed, heights.default],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));
  const grabberStyle = useAnimatedStyle(() => ({
    backgroundColor: photo
      ? interpolateColor(
          Math.max(
            0,
            Math.min(1, (height.value - heights.collapsed) / (heights.default - heights.collapsed)),
          ),
          [0, 1],
          ["#8e8e8e", "#ffffff"],
        )
      : "#8e8e8e",
  }));
  // Keep the component identity stable across settled state updates so React
  // never unmounts the handle at the end of a drag.
  const renderHandle = () => (
    <View className="z-[1] h-0">
      <Pressable
        onPress={() => {
          onChange(states[(index + 1) % 3]!);
        }}
        className="absolute left-0 right-0 top-0 items-center pb-[18px] pt-[10px]"
        accessibilityRole="button"
        accessibilityLabel="Resize place card"
        accessibilityHint="Tap to cycle card sizes, or drag up or down"
      >
        <Animated.View className="h-[5px] w-[50px] rounded-[3px]" style={grabberStyle} />
      </Pressable>
    </View>
  );

  if (target.kind === "home" || target.kind === "pending") {
    return null;
  }

  const roomPrefix =
    target.kind === "room" && title.startsWith(`${target.buildingCode} `)
      ? target.buildingCode
      : null;

  const content = (state: SheetState, measuring = false) => {
    const showHero = Boolean(photo && (state !== "collapsed" || !measuring));
    return (
      <View>
        {showHero && photo ? (
          <Animated.View
            className="relative h-[184px] w-full overflow-hidden"
            style={!measuring ? heroStyle : undefined}
          >
            <Image source={photo} className="h-full w-full" resizeMode="cover" />
          </Animated.View>
        ) : null}
        {!photo ? <View className="h-[21px]" /> : null}

        <View
          className={`px-[18px] ${photo ? "pt-[24px]" : "pt-[6px]"}`}
          style={{ paddingBottom: Math.max(28, insets.bottom + 12) }}
        >
          <View className="flex-row items-center gap-[12px]">
            <Text
              className="flex-1 text-[22px] font-semibold leading-[28px] text-ink"
              numberOfLines={2}
            >
              {roomPrefix ? (
                <>
                  <Text className="underline">{roomPrefix}</Text>
                  {title.slice(roomPrefix.length)}
                </>
              ) : (
                title
              )}
            </Text>
            {target.kind === "room" && roomType ? (
              <View className="max-w-[45%] flex-row items-center gap-[5px] rounded-[4px] border border-line px-[8px] py-[4px]">
                <DoorClosed strokeWidth={1.8} size={15} color={theme.brandDark} />
                <Text className="text-[13px] font-medium text-brandDark">{roomType}</Text>
              </View>
            ) : (target.kind === "building" || target.kind === "floor") && subtitle ? (
              <View className="max-w-[45%] flex-row items-center gap-[5px] rounded-[4px] border border-line px-[8px] py-[4px]">
                <Text className="text-[13px] font-medium text-brandDark">{subtitle}</Text>
              </View>
            ) : null}
          </View>

          <View className="mt-[14px] flex-row items-center justify-between">
            <Pressable
              className="flex-row items-center gap-[8px] rounded-[100px] bg-green px-[16px] py-[10px]"
              onPress={onDirections}
            >
              <ArrowRight strokeWidth={2.2} size={18} color="#ffffff" />
              <Text className="text-[15px] font-semibold text-white">Directions</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Share"
              onPress={onShare}
              className="h-[38px] w-[38px] items-center justify-center rounded-[19px] bg-canvas"
            >
              <Share strokeWidth={1.9} size={19} color={theme.ink} />
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View className="flex-1" pointerEvents="box-none">
      <GestureDetector gesture={pan}>
        <Animated.View
          className="absolute bottom-0 left-0 right-0 overflow-hidden rounded-t-[14px] bg-paper shadow-[0_-2px_10px_#000000] [-rn-shadow-opacity:0.14] [-rn-elevation:8]"
          style={sheetStyle}
        >
          {renderHandle()}
          <ScrollView bounces={false} scrollEnabled={sheet === "expanded"}>
            {content(sheet)}
            {sheet === "expanded" ? (
              <View className="min-h-[180px] items-center justify-center border-t border-line p-[28px]">
                <Text className="text-[16px] italic text-muted">
                  More information coming after Winter Break 2026...
                </Text>
              </View>
            ) : null}
          </ScrollView>
        </Animated.View>
      </GestureDetector>
      {(["collapsed", "default"] as const).map((state) => (
        <View
          key={state}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute left-0 right-0 -z-[1] opacity-0"
          onLayout={({ nativeEvent }) => {
            const next = Math.ceil(nativeEvent.layout.height);
            setMeasured((current) =>
              current[state] === next ? current : { ...current, [state]: next },
            );
          }}
        >
          {content(state, true)}
        </View>
      ))}
    </View>
  );
};
