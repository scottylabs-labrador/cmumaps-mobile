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
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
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
        (released < heights.collapsed - 80 ||
          (index === 0 && event.velocityY > 1100 && released < heights.collapsed + 24))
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
    <View style={styles.handleAnchor}>
      <Pressable
        onPress={() => {
          onChange(states[(index + 1) % 3]!);
        }}
        style={styles.persistentHandle}
        accessibilityRole="button"
        accessibilityLabel="Resize place card"
        accessibilityHint="Tap to cycle card sizes, or drag up or down"
      >
        <Animated.View style={[styles.grabber, grabberStyle]} />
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
          <Animated.View style={[styles.heroWrap, !measuring ? heroStyle : null]}>
            <Image source={photo} style={styles.hero} resizeMode="cover" />
          </Animated.View>
        ) : null}
        {!photo ? <View style={styles.handleSpacer} /> : null}

        <View
          style={[
            styles.body,
            photo ? styles.bodyWithHero : null,
            { paddingBottom: Math.max(28, insets.bottom + 12) },
          ]}
        >
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={2}>
              {roomPrefix ? (
                <>
                  <Text style={styles.roomCodeUnderline}>{roomPrefix}</Text>
                  {title.slice(roomPrefix.length)}
                </>
              ) : (
                title
              )}
            </Text>
            {target.kind === "room" && roomType ? (
              <View style={styles.roomBadge}>
                <DoorClosed strokeWidth={1.8} size={15} color={theme.brandDark} />
                <Text style={styles.roomBadgeText}>{roomType}</Text>
              </View>
            ) : (target.kind === "building" || target.kind === "floor") && subtitle ? (
              <Text style={styles.buildingAlias}>{subtitle}</Text>
            ) : null}
          </View>

          <View style={styles.actions}>
            <Pressable style={styles.primary} onPress={onDirections}>
              <ArrowRight strokeWidth={2.2} size={18} color="#ffffff" />
              <Text style={styles.primaryText}>Directions</Text>
            </Pressable>
            <Pressable accessibilityLabel="Share" onPress={onShare} style={styles.shareIcon}>
              <Share strokeWidth={1.9} size={19} color={theme.ink} />
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container} pointerEvents="box-none">
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.inlineSheet, styles.shadowWrap, styles.sheet, sheetStyle]}>
          {renderHandle()}
          <ScrollView bounces={false} scrollEnabled={sheet === "expanded"}>
            {content(sheet)}
            {sheet === "expanded" ? (
              <View style={styles.placeholder}>
                <Text style={styles.placeholderText}>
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
          style={styles.measure}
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

const styles = StyleSheet.create({
  inlineSheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
  },
  container: {
    flex: 1,
  },
  shadowWrap: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    shadowColor: theme.shadow,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 8,
  },
  sheet: {
    backgroundColor: theme.paper,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: "hidden",
  },
  measure: {
    position: "absolute",
    left: 0,
    right: 0,
    opacity: 0,
    zIndex: -1,
  },
  placeholder: {
    borderTopWidth: 1,
    borderTopColor: theme.line,
    padding: 28,
    minHeight: 180,
    alignItems: "center",
    justifyContent: "center",
  },
  placeholderText: {
    color: theme.muted,
    fontSize: 16,
    fontStyle: "italic",
  },
  heroWrap: {
    height: 184,
    overflow: "hidden",
    position: "relative",
    width: "100%",
  },
  hero: {
    height: "100%",
    width: "100%",
  },
  handleAnchor: {
    height: 0,
    zIndex: 1,
  },
  persistentHandle: {
    alignItems: "center",
    left: 0,
    paddingTop: 10,
    paddingBottom: 18,
    position: "absolute",
    right: 0,
    top: 0,
  },
  handleSpacer: {
    height: 21,
  },
  grabber: {
    backgroundColor: "#8e8e8e",
    borderRadius: 3,
    height: 5,
    width: 50,
  },
  body: {
    paddingBottom: 28,
    paddingHorizontal: 18,
    paddingTop: 6,
  },
  bodyWithHero: {
    paddingTop: 24,
  },
  roomBadge: {
    alignItems: "center",
    maxWidth: "45%",
    borderColor: theme.line,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  roomBadgeText: {
    color: theme.brandDark,
    fontSize: 13,
    fontWeight: "500",
  },
  titleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
  },
  title: {
    color: theme.ink,
    flex: 1,
    fontSize: 22,
    fontWeight: "600",
    lineHeight: 28,
  },
  roomCodeUnderline: {
    textDecorationLine: "underline",
  },
  shareIcon: {
    alignItems: "center",
    backgroundColor: theme.canvas,
    borderRadius: 19,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  buildingAlias: {
    color: theme.muted,
    fontSize: 14,
    minWidth: 38,
    flexShrink: 0,
    maxWidth: "35%",
    textAlign: "right",
  },
  actions: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 14,
  },
  primary: {
    alignItems: "center",
    backgroundColor: theme.green,
    borderRadius: 100,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  primaryText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
  },
});
