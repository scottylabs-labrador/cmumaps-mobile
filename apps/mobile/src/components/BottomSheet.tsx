import { type ReactNode, useLayoutEffect, useRef } from "react";
import {
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
  useWindowDimensions,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { SheetState } from "@/store";
import {
  resolveSheetRelease,
  shouldDismissFixedSheet,
  shouldDismissPlaceSheet,
} from "../lib/bottomSheetMotion";

const PLACE_SPRING = { damping: 36, stiffness: 260, overshootClamping: true };
const EXIT_TIMING = { duration: 180 };

const useStableCallback = <Args extends unknown[]>(callback: (...args: Args) => void) => {
  const latest = useRef(callback);
  latest.current = callback;
  return useRef((...args: Args) => latest.current(...args)).current;
};

interface SurfaceProps {
  className?: string;
  style?: StyleProp<ViewStyle>;
}

interface StaticProps extends SurfaceProps {
  mode: "static";
  /** Slide down, then call onClose. Used when the map dismisses the card. */
  closing?: boolean;
  onClose?: () => void;
  children: ReactNode;
}

interface DismissProps extends SurfaceProps {
  mode: "dismiss";
  visible: boolean;
  onClose: () => void;
  /** Slide down, then call onClose. Used when the map dismisses the card. */
  closing?: boolean;
  /** Use place-card drag and dismissal settings with the fixed rest as the collapsed point. */
  dismissLikeCollapsed?: boolean;
  /** When supplied, only this handle can start a drag. */
  dragHandle?: ReactNode;
  children: ReactNode;
}

interface SnapProps extends SurfaceProps {
  mode: "snap";
  sheet: SheetState;
  heights: Record<SheetState, number>;
  /** Live height, also used by content that animates with the sheet. */
  height: SharedValue<number>;
  onChange: (sheet: SheetState) => void;
  onClose: () => void;
  /** Collapse to height 0, then call onClose. Used when the map dismisses the card. */
  closing?: boolean;
  /** Snap targets for drag release. Defaults to collapsed, default, and expanded. */
  snaps?: readonly SheetState[];
  /** When supplied, only this handle can start a drag. */
  dragHandle?: ReactNode;
  children: ReactNode;
}

export const BottomSheet = (props: StaticProps | DismissProps | SnapProps) => {
  if (props.mode === "static") {
    return <StaticSheet {...props} />;
  }
  return <DraggableSheet {...props} />;
};

const StaticSheet = ({ className, style, children, closing, onClose }: StaticProps) => {
  const { height: windowHeight } = useWindowDimensions();
  const offset = useSharedValue(windowHeight);
  const notifyClose = useStableCallback(onClose ?? (() => undefined));
  useLayoutEffect(() => {
    if (closing) return;
    cancelAnimation(offset);
    offset.value = windowHeight;
    offset.value = withSpring(0, PLACE_SPRING);
    return () => cancelAnimation(offset);
  }, [offset, windowHeight, closing]);
  useLayoutEffect(() => {
    if (!closing || !onClose) return;
    cancelAnimation(offset);
    offset.value = withTiming(windowHeight, EXIT_TIMING, (finished) => {
      if (finished) scheduleOnRN(notifyClose);
    });
    return () => cancelAnimation(offset);
  }, [closing, onClose, notifyClose, offset, windowHeight]);
  const motionStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value }],
  }));
  return (
    <Animated.View className={className} style={[style, motionStyle]}>
      {children}
    </Animated.View>
  );
};

const DraggableSheet = (props: DismissProps | SnapProps) => {
  const { height: windowHeight } = useWindowDimensions();
  const { onClose, closing = false } = props;
  const notifyClose = useStableCallback(onClose);
  const isSnap = props.mode === "snap";
  const snap = isSnap ? props : undefined;
  const dismiss = props.mode === "dismiss" ? props : undefined;
  const dragHandle = dismiss?.dragHandle ?? snap?.dragHandle;
  const dismissLikeCollapsed = dismiss?.dismissLikeCollapsed ?? false;
  const activationDistance = isSnap || dismissLikeCollapsed ? 6 : 8;
  const { heights, sheet, onChange, snaps } = snap ?? {};
  const settled = heights && sheet ? heights[sheet] : 0;
  const maxSnapHeight = heights
    ? Math.max(...(snaps?.map((point) => heights[point]) ?? [heights.expanded]))
    : 0;
  const visible = dismiss?.visible ?? true;
  // Dismiss sheets start below the fold so the first paint can spring upward.
  const translation = useSharedValue(props.mode === "dismiss" ? windowHeight : 0);
  const position = snap?.height ?? translation;
  const startPosition = useSharedValue(settled);
  const dragging = useSharedValue(false);
  const measuredHeight = useSharedValue(0);
  const measureHeight = (event: LayoutChangeEvent) => {
    measuredHeight.value = event.nativeEvent.layout.height;
  };

  const isDismiss = props.mode === "dismiss";
  useLayoutEffect(() => {
    if (!isDismiss || closing) return;
    cancelAnimation(position);
    if (visible) {
      position.value = windowHeight;
      position.value = withSpring(0, PLACE_SPRING);
    } else {
      position.value = windowHeight;
    }
    return () => cancelAnimation(position);
  }, [isDismiss, visible, closing, position, windowHeight]);

  useLayoutEffect(() => {
    if (!isDismiss || !closing) return;
    cancelAnimation(position);
    const destination =
      dismissLikeCollapsed && measuredHeight.value > 0
        ? Math.max(measuredHeight.value, position.value)
        : Math.max(windowHeight, position.value);
    position.value = withTiming(destination, EXIT_TIMING, (finished) => {
      if (finished) scheduleOnRN(notifyClose);
    });
    return () => cancelAnimation(position);
  }, [
    isDismiss,
    closing,
    position,
    windowHeight,
    dismissLikeCollapsed,
    measuredHeight,
    notifyClose,
  ]);

  useLayoutEffect(() => {
    if (!isSnap || closing) return;
    if (sheet && !dragging.value) {
      position.value = withSpring(settled, PLACE_SPRING);
    }
  }, [position, dragging, sheet, settled, isSnap, closing]);

  useLayoutEffect(() => {
    if (!isSnap || !closing) return;
    cancelAnimation(position);
    position.value = withTiming(0, EXIT_TIMING, (finished) => {
      if (finished) scheduleOnRN(notifyClose);
    });
    return () => cancelAnimation(position);
  }, [closing, isSnap, position, notifyClose]);

  const pan = usePanGesture({
    enabled: visible && !closing,
    activeOffsetY: [-activationDistance, activationDistance],
    failOffsetX: [-20, 20],
    onActivate: () => {
      "worklet";
      cancelAnimation(position);
      dragging.value = true;
      startPosition.value = position.value;
    },
    onUpdate: ({ translationY }) => {
      "worklet";
      position.value = heights
        ? Math.max(0, Math.min(maxSnapHeight, startPosition.value - translationY))
        : Math.max(0, startPosition.value + translationY);
    },
    onDeactivate: ({ translationY, velocityY, canceled }) => {
      "worklet";
      dragging.value = false;
      if (heights && sheet && onChange) {
        const next = resolveSheetRelease(
          sheet,
          heights,
          startPosition.value - translationY,
          velocityY,
          canceled,
          snaps,
        );
        if (next !== "dismiss") {
          position.value = withSpring(heights[next], {
            ...PLACE_SPRING,
            velocity: -velocityY,
          });
          scheduleOnRN(onChange, next);
          return;
        }
        position.value = withTiming(0, EXIT_TIMING, (finished) => {
          if (finished) scheduleOnRN(notifyClose);
        });
        return;
      }
      const shouldDismiss = dismissLikeCollapsed
        ? shouldDismissPlaceSheet(startPosition.value + translationY, velocityY, true, canceled)
        : shouldDismissFixedSheet(translationY, velocityY, canceled);
      if (!shouldDismiss) {
        // Fixed sheets animate downward translation, whereas snap sheets animate height.
        position.value = withSpring(
          0,
          dismissLikeCollapsed
            ? { ...PLACE_SPRING, velocity: velocityY }
            : { damping: 18, stiffness: 180 },
        );
        return;
      }
      const destination =
        dismissLikeCollapsed && measuredHeight.value > 0
          ? Math.max(measuredHeight.value, position.value)
          : Math.max(windowHeight, position.value + 1);
      position.value = withTiming(destination, EXIT_TIMING, (finished) => {
        if (finished) scheduleOnRN(notifyClose);
      });
    },
  });

  const motionStyle = useAnimatedStyle(() =>
    heights ? { height: position.value } : { transform: [{ translateY: position.value }] },
  );
  const surface = (
    <Animated.View
      className={props.className}
      style={[props.style, motionStyle]}
      onLayout={dismissLikeCollapsed ? measureHeight : undefined}
    >
      {dragHandle ? <GestureDetector gesture={pan}>{dragHandle}</GestureDetector> : null}
      {props.children}
    </Animated.View>
  );
  return dragHandle ? surface : <GestureDetector gesture={pan}>{surface}</GestureDetector>;
};
