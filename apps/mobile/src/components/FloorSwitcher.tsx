import * as Haptics from "expo-haptics";
import { useEffect, useMemo, useRef } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";

interface Props {
  floors: string[];
  current?: string;
  onSelect: (floor: string) => void;
}

const STEP_PX = 58;
const ARC_RADIUS = 76;
const ANGLE_STEP = (50 * Math.PI) / 180;

const DELTAS = [2, 1.5, 1, 0.5, 0, -0.5, -1, -1.5, -2];
const ARC_X = DELTAS.map((delta) => ARC_RADIUS * (Math.cos(delta * ANGLE_STEP) - 1));
const ARC_Y = DELTAS.map((delta) => ARC_RADIUS * Math.sin(delta * ANGLE_STEP));
const SCALES = [0.65, 0.74, 0.83, 0.94, 1, 0.94, 0.83, 0.74, 0.65];
const OPACITIES = [0, 0.25, 1, 1, 1, 1, 1, 0.25, 0];

const tickSelection = () => {
  void Haptics.selectionAsync().catch(() => {
    // Haptic feedback is optional and must not interrupt floor selection.
  });
};

export const FloorSwitcher = ({ floors, current, onSelect }: Props) => {
  const index = Math.max(0, floors.indexOf(current ?? ""));
  const progress = useRef(new Animated.Value(index)).current;
  const progressValue = useRef(index);
  const dragStart = useRef(index);
  const lastHapticIndex = useRef(index);
  const dragging = useRef(false);
  const floorsRef = useRef(floors);
  const currentRef = useRef(current);
  const onSelectRef = useRef(onSelect);
  floorsRef.current = floors;
  currentRef.current = current;
  onSelectRef.current = onSelect;

  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      progressValue.current = value;
    });
    return () => progress.removeListener(id);
  }, [progress]);

  useEffect(() => {
    if (dragging.current) {
      return;
    }
    if (Math.abs(progressValue.current - index) < 0.01) {
      return;
    }
    Animated.timing(progress, {
      toValue: index,
      duration: 220,
      useNativeDriver: false,
    }).start();
  }, [index, progress]);

  const settleToNearest = useRef(() => {
    const max = Math.max(0, floorsRef.current.length - 1);
    const value = progressValue.current;
    const target = Math.max(0, Math.min(max, Math.round(value)));
    Animated.timing(progress, {
      toValue: target,
      duration: Math.max(80, Math.abs(value - target) * 180),
      useNativeDriver: false,
    }).start(({ finished }) => {
      dragging.current = false;
      if (!finished) {
        return;
      }
      progressValue.current = target;
      const floor = floorsRef.current[target];
      if (floor && floor !== currentRef.current) {
        onSelectRef.current(floor);
      }
    });
  }).current;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 6,
        onPanResponderGrant: () => {
          dragging.current = true;
          progress.stopAnimation((value) => {
            progressValue.current = value;
            dragStart.current = value;
            lastHapticIndex.current = Math.max(
              0,
              Math.min(floorsRef.current.length - 1, Math.round(value)),
            );
          });
          dragStart.current = progressValue.current;
        },
        onPanResponderMove: (_, gesture) => {
          const max = Math.max(0, floorsRef.current.length - 1);
          const next = Math.max(0, Math.min(max, dragStart.current - gesture.dy / STEP_PX));
          progress.setValue(next);
          const nextIndex = Math.round(next);
          if (nextIndex !== lastHapticIndex.current) {
            lastHapticIndex.current = nextIndex;
            tickSelection();
          }
        },
        onPanResponderRelease: settleToNearest,
        onPanResponderTerminate: settleToNearest,
      }),
    [progress, settleToNearest],
  );

  if (floors.length === 0) {
    return null;
  }

  return (
    <View
      className="h-[208px] w-[208px] rounded-[104px] shadow-[0_4px_8px_#000000] [-rn-shadow-opacity:0.2] [-rn-elevation:6]"
      {...pan.panHandlers}
    >
      <View className="h-[208px] w-[208px] overflow-hidden rounded-[104px] bg-white">
        {floors.map((floor, floorIndex) => {
          const inputRange = DELTAS.map((delta) => floorIndex - delta);
          const translateX = progress.interpolate({
            inputRange,
            outputRange: ARC_X,
            extrapolate: "clamp",
          });
          const translateY = progress.interpolate({
            inputRange,
            outputRange: ARC_Y,
            extrapolate: "clamp",
          });
          const scale = progress.interpolate({
            inputRange,
            outputRange: SCALES,
            extrapolate: "clamp",
          });
          const opacity = progress.interpolate({
            inputRange,
            outputRange: OPACITIES,
            extrapolate: "clamp",
          });
          const selected = floor === current;
          const visible = Math.abs(floorIndex - index) <= 2;

          // Native-driver interpolation values cannot be represented by static classes.
          return (
            <Animated.View
              key={floor}
              className="absolute left-[156px] top-[81px] h-[46px] w-[46px]"
              style={{
                opacity,
                transform: [{ translateX }, { translateY }, { scale }],
              }}
              pointerEvents={visible ? "box-none" : "none"}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Floor ${floor}`}
                accessibilityState={{ selected }}
                onPress={() => {
                  if (floor !== currentRef.current) {
                    tickSelection();
                  }
                  onSelect(floor);
                }}
                className={`h-[46px] w-[46px] items-center justify-center rounded-[23px] px-[4px] ${selected ? "bg-brand" : "bg-brandLight"}`}
              >
                <Text
                  className={`font-inter-semibold text-white ${selected ? "text-[20px]" : "text-[16px]"}`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {floor}
                </Text>
              </Pressable>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
};
