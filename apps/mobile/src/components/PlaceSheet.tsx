import { type PrinterSupportPart } from "@cmumaps/common";
import { ArrowRight, DoorClosed, Share } from "lucide-react-native";
import { useEffect, useState } from "react";
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BottomSheet } from "@/components/BottomSheet";
import { PrinterCapabilityTags } from "@/components/PrinterCapabilityChip";
import { sheetStates, snapHeights } from "@/lib/bottomSheetMotion";
import { locationImage } from "@/lib/locationImage";
import { type CampusTarget, targetBuildingCode, targetMappedRoom } from "@/lib/campusTarget";
import type { SheetState } from "@/store";
import { theme } from "@/theme";

const printerSheetStates = ["collapsed", "default"] as const satisfies readonly SheetState[];

const PrinterSupportText = ({ parts }: { parts: PrinterSupportPart[] }) => (
  <Text className="font-sans text-[15px] text-muted">
    {parts.map((part, index) =>
      part.type === "link" ? (
        <Text
          key={`${part.href}:${index}`}
          accessibilityRole="link"
          className="font-sans text-[15px] text-brand"
          onPress={() => {
            void Linking.openURL(part.href);
          }}
        >
          {part.label}
        </Text>
      ) : (
        <Text key={`text:${index}`}>{part.value}</Text>
      ),
    )}
  </Text>
);

interface Props {
  target: CampusTarget;
  title: string;
  subtitle: string;
  roomType?: string;
  printerUnavailable?: boolean;
  sheet: SheetState;
  top: number;
  closing?: boolean;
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
  printerUnavailable = false,
  sheet,
  top,
  closing = false,
  onChange,
  onClose,
  onDirections,
  onShare,
}: Props) => {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [measured, setMeasured] = useState({ collapsed: 160, default: 360 });
  const isPrinter = target.kind === "printer";
  const snaps = isPrinter ? printerSheetStates : sheetStates;
  const measuredHeights = snapHeights(measured, windowHeight - top);
  const heights = isPrinter
    ? { ...measuredHeights, expanded: measuredHeights.default }
    : measuredHeights;
  const sheetForSnaps = isPrinter && sheet === "expanded" ? "default" : sheet;
  const index = snaps.findIndex((point) => point === sheetForSnaps);
  // Start at 0 so BottomSheet springs the card up on mount.
  const height = useSharedValue(0);
  const printer = isPrinter ? target.details : undefined;
  const directionsDisabled = isPrinter && !printer;
  const photo = locationImage(targetBuildingCode(target), targetMappedRoom(target)?.roomName);

  useEffect(() => {
    if (isPrinter && sheet === "expanded") {
      onChange("default");
    }
  }, [isPrinter, sheet, onChange]);
  // UI-thread animation values and safe-area measurements remain runtime styles.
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
          const nextIndex = index < 0 ? 0 : (index + 1) % snaps.length;
          onChange(snaps[nextIndex]!);
        }}
        className="absolute left-0 right-0 top-0 items-center pb-[18px] pt-[10px]"
        accessibilityRole="button"
        accessibilityLabel="Resize place card"
        accessibilityHint={
          isPrinter
            ? "Tap to switch between compact and default card sizes, or drag up or down"
            : "Tap to cycle card sizes, or drag up or down"
        }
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
              className="flex-1 text-[22px] font-inter-semibold leading-[28px] text-ink"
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
                <Text className="text-[13px] font-inter-medium text-brandDark">{roomType}</Text>
              </View>
            ) : (target.kind === "building" || target.kind === "floor") && subtitle ? (
              <View className="max-w-[45%] flex-row items-center gap-[5px] rounded-[4px] border border-line px-[8px] py-[4px]">
                <Text className="text-[13px] font-inter-medium text-brandDark">{subtitle}</Text>
              </View>
            ) : null}
          </View>

          {target.kind === "printer" ? (
            <View className="mt-[6px] gap-[6px]">
              <Text className="font-sans text-[15px] text-muted">
                {printer
                  ? subtitle
                  : printerUnavailable
                    ? "Printer details unavailable."
                    : "Loading printer details…"}
              </Text>
              {printer && state !== "collapsed" ? (
                <PrinterCapabilityTags capabilities={printer.capabilities} />
              ) : null}
              {printer && printer.support.length > 0 ? (
                <PrinterSupportText parts={printer.support} />
              ) : null}
            </View>
          ) : null}

          <View className="mt-[14px] flex-row items-center justify-between">
            <Pressable
              className={`flex-row items-center gap-[8px] rounded-[100px] bg-green px-[16px] py-[10px]${directionsDisabled ? " opacity-50" : ""}`}
              accessibilityRole="button"
              disabled={directionsDisabled}
              accessibilityState={{ disabled: directionsDisabled }}
              onPress={onDirections}
            >
              <ArrowRight strokeWidth={2.2} size={18} color="#ffffff" />
              <Text className="text-[15px] font-inter-semibold text-white">Directions</Text>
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
      <BottomSheet
        mode="snap"
        className="absolute bottom-0 left-0 right-0 overflow-hidden rounded-t-[14px] bg-paper shadow-[0_-2px_10px_#000000] [-rn-shadow-opacity:0.14] [-rn-elevation:8]"
        sheet={sheetForSnaps}
        heights={heights}
        height={height}
        closing={closing}
        snaps={snaps}
        onChange={onChange}
        onClose={onClose}
      >
        {renderHandle()}
        <ScrollView bounces={false} scrollEnabled={sheetForSnaps === "expanded"}>
          {content(sheetForSnaps)}
          {sheetForSnaps === "expanded" ? (
            <View className="min-h-[180px] items-center justify-center border-t border-line p-[28px]">
              <Text className="text-[16px] font-inter-italic text-muted">
                More information coming after Winter Break 2026...
              </Text>
            </View>
          ) : null}
        </ScrollView>
      </BottomSheet>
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
