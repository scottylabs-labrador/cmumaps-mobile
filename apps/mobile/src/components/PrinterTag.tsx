import { Bus, Printer } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, Text } from "react-native";

const tagInk = "#0a6b94";
const FADE_MS = 150;

function ScopeTag({
  visible,
  onPress,
  shuttle = false,
}: {
  visible: boolean;
  onPress: () => void;
  shuttle?: boolean;
}) {
  const opacity = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
    }

    let cancelled = false;
    Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: FADE_MS,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!cancelled && finished && !visible) {
        setMounted(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [visible, opacity]);

  if (!mounted) {
    return null;
  }

  // Keep live Animated values in style; classes describe only the static layout.
  return (
    <Animated.View
      style={{ opacity }}
      pointerEvents={visible ? "auto" : "none"}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!visible}
    >
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        className="h-[32px] flex-row items-center gap-[6px] self-start rounded-[4px] bg-[#e7f5fa] px-[10px] shadow-[0_2px_4px_#000000] [-rn-elevation:2] [-rn-shadow-opacity:0.14]"
      >
        {shuttle ? <Bus size={20} color={tagInk} /> : <Printer size={20} color={tagInk} />}
        <Text className="font-inter-semibold text-[14px] leading-[20px] text-[#0a6b94]">
          {shuttle ? "Shuttle" : "Printers"}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

type TagProps = { visible: boolean; onPress: () => void };
export const PrinterTag = (props: TagProps) => <ScopeTag {...props} />;
export const ShuttleTag = (props: TagProps) => <ScopeTag {...props} shuttle />;
