import * as WebBrowser from "expo-web-browser";
import { Animated, Image, Pressable, Text, View } from "react-native";
import { aboutDescription, credits, privacyPolicyUrl } from "@/content/about";
import { useSwipeToDismiss } from "@/hooks/useSwipeToDismiss";

interface Props {
  visible: boolean;
  onClose: () => void;
  onReport: () => void;
}

export const AboutPanel = ({ visible, onClose, onReport }: Props) => {
  const { dragY, panHandlers } = useSwipeToDismiss(onClose, { visible });

  if (!visible) {
    return null;
  }

  return (
    // The swipe translation is driven by Animated at runtime.
    <Animated.View
      {...panHandlers}
      className="rounded-t-[20px] bg-paper pb-[28px]"
      style={{ transform: [{ translateY: dragY }] }}
    >
      <View className="items-center py-[10px]" accessibilityRole="adjustable">
        <View className="h-[4px] w-[48px] rounded-[4px] bg-line" />
      </View>
      <View className="items-center px-[24px] pb-[8px]">
        <Image
          source={require("../../assets/icon.png")}
          className="mb-[12px] h-[72px] w-[72px] rounded-[16px]"
        />
        <Text className="mb-[8px] text-[22px] font-bold text-ink">About CMU Maps</Text>
        <Text className="text-center leading-[22px] text-muted">{aboutDescription}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Report a problem"
          onPress={onReport}
          className="mt-[12px] min-h-[44px] justify-center rounded-[10px] bg-canvas px-[14px] py-[10px]"
        >
          <Text className="text-center text-[13px] font-medium leading-[22px] text-brandDark">
            Shake your device to report a problem.
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            WebBrowser.openBrowserAsync(privacyPolicyUrl).catch(() => undefined);
          }}
          className="mt-[16px] py-[8px]"
        >
          <Text className="font-bold text-greenDark underline">Privacy Policy</Text>
        </Pressable>
        <Text className="mb-[6px] mt-[20px] text-[16px] font-bold text-ink">Credits</Text>
        <Text className="text-center leading-[22px] text-muted">
          <Text className="font-bold">Developer:</Text> {credits.developer}
        </Text>
        <Text className="text-center leading-[22px] text-muted">
          <Text className="font-bold">Designer:</Text> {credits.designer}
        </Text>
        <Text className="mt-[8px] text-center leading-[22px] text-muted">
          <Text className="font-bold">Special Thanks</Text>
          {" to the "}
          <Text
            accessibilityRole="link"
            className="text-greenDark underline"
            onPress={() => {
              WebBrowser.openBrowserAsync("https://cmumaps.com").catch(() => undefined);
            }}
          >
            CMU Maps Web Team
          </Text>
          {" and "}
          <Text
            accessibilityRole="link"
            className="text-greenDark underline"
            onPress={() => {
              WebBrowser.openBrowserAsync(
                "https://www.cmu.edu/enterprise-space/esim/index.html",
              ).catch(() => undefined);
            }}
          >
            CMU ESIM Services
          </Text>
          {" for the data support!"}
        </Text>
        <Text className="mt-[16px] text-center leading-[22px] text-muted">
          Made with ❤ by{" "}
          <Text
            accessibilityRole="link"
            className="text-brand underline"
            onPress={() => {
              WebBrowser.openBrowserAsync("https://www.scottylabs.org/").catch(() => undefined);
            }}
          >
            ScottyLabs
          </Text>
        </Text>
      </View>
    </Animated.View>
  );
};
