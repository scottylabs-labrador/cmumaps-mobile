import { Image } from "expo-image";
import { ArrowRight, DoorClosed, Headset, Share } from "lucide-react-native";
import { useEffect, useState } from "react";
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import {
  Linking,
  Modal,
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
import { type CampusTarget, targetBuildingCode, targetMappedRoom } from "@/lib/campusTarget";
import { useLocationImage } from "@/lib/locationImage";
import { type PrinterSupportContact, printerSupport } from "@/lib/placeSheet";
import type { SheetState } from "@/store";
import { theme } from "@/theme";

const openSupportContact = (href: string) => {
  void Linking.openURL(href);
};

type SupportSheetContent =
  | { kind: "actions"; contacts: readonly PrinterSupportContact[] }
  | { kind: "text"; label: string };

/** Bottom-docked UIAlertController-style sheet for printer support. */
const PrinterSupportSheet = ({
  content,
  onClose,
}: {
  content: SupportSheetContent | null;
  onClose: () => void;
}) => {
  const insets = useSafeAreaInsets();
  const open = content !== null;

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/35">
        <Pressable className="absolute inset-0" accessibilityLabel="Dismiss" onPress={onClose} />
        <View className="px-[8px]" style={{ paddingBottom: Math.max(8, insets.bottom) }}>
          <View className="overflow-hidden rounded-[14px] bg-[#f2f2f7]">
            <Text className="px-[16px] pb-[12px] pt-[14px] text-center text-[13px] font-inter-semibold text-black/60">
              Printing Support
            </Text>
            {content?.kind === "actions" ? (
              content.contacts.map((contact) => (
                <Pressable
                  key={contact.href}
                  accessibilityRole="button"
                  accessibilityLabel={contact.label}
                  className="min-h-[57px] items-center justify-center border-t border-black/15 px-[12px]"
                  onPress={() => {
                    onClose();
                    openSupportContact(contact.href);
                  }}
                >
                  <Text className="text-center text-[20px] font-sans text-[#007AFF]">
                    {contact.label}
                  </Text>
                </Pressable>
              ))
            ) : content?.kind === "text" ? (
              <View className="min-h-[57px] items-center justify-center border-t border-black/15 px-[16px] py-[14px]">
                <Text className="text-center text-[17px] font-sans text-ink">{content.label}</Text>
              </View>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            className="mt-[8px] min-h-[57px] items-center justify-center rounded-[14px] bg-[#f2f2f7]"
            onPress={onClose}
          >
            <Text className="text-center text-[20px] font-inter-semibold text-[#007AFF]">
              Cancel
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const printerSheetStates = ["collapsed", "default"] as const satisfies readonly SheetState[];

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
  const [supportSheet, setSupportSheet] = useState<SupportSheetContent | null>(null);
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
  const support = printer ? printerSupport(printer.support) : null;
  const { photo, onPhotoError } = useLocationImage(
    targetBuildingCode(target),
    targetMappedRoom(target)?.roomName,
  );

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
            {!measuring && (
              <Image
                source={photo}
                style={{ width: "100%", height: "100%" }}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={photo}
                onError={onPhotoError}
              />
            )}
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

          {target.kind === "printer" && (!printer || (state !== "collapsed" && printer)) ? (
            <View className="mt-[6px] gap-[6px]">
              {!printer ? (
                <Text className="font-sans text-[15px] text-muted">
                  {printerUnavailable ? "Printer details unavailable." : "Loading printer details…"}
                </Text>
              ) : (
                <PrinterCapabilityTags capabilities={printer.capabilities} />
              )}
            </View>
          ) : null}

          <View className="mt-[14px] flex-row items-center justify-between gap-[8px]">
            <View className="min-w-0 flex-1 flex-row items-center gap-[8px]">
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
              {support ? (
                <Pressable
                  className="flex-row items-center gap-[8px] rounded-[100px] bg-brand px-[16px] py-[10px]"
                  accessibilityRole="button"
                  accessibilityLabel="Support"
                  accessibilityHint="Opens printing support at the bottom of the screen"
                  onPress={() => {
                    setSupportSheet(
                      support.kind === "actions"
                        ? { kind: "actions", contacts: support.contacts }
                        : { kind: "text", label: support.label },
                    );
                  }}
                >
                  <Headset strokeWidth={2} size={18} color="#ffffff" />
                  <Text className="text-[15px] font-inter-semibold text-white">Support</Text>
                </Pressable>
              ) : null}
            </View>
            <Pressable
              accessibilityLabel="Share"
              onPress={onShare}
              className="h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[19px] bg-canvas"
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
      <PrinterSupportSheet
        content={supportSheet}
        onClose={() => {
          setSupportSheet(null);
        }}
      />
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
