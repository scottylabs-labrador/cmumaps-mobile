import * as WebBrowser from "expo-web-browser";
import { Image, Pressable, Text, View } from "react-native";
import { BottomSheet } from "@/components/BottomSheet";
import { aboutDescription, credits, privacyPolicyUrl } from "@/content/about";

interface Props {
  visible: boolean;
  closing?: boolean;
  onClose: () => void;
  onReport: () => void;
}

export const AboutPanel = ({ visible, closing = false, onClose, onReport }: Props) => {
  if (!visible && !closing) {
    return null;
  }

  return (
    <BottomSheet
      mode="dismiss"
      dismissLikeCollapsed
      visible={visible}
      closing={closing}
      onClose={onClose}
      className="rounded-t-[20px] bg-paper pb-[28px]"
    >
      <View className="items-center py-[10px]" accessibilityRole="adjustable">
        <View className="h-[4px] w-[48px] rounded-[4px] bg-line" />
      </View>
      <View className="items-center px-[24px] pb-[8px]">
        <Image
          source={require("../../assets/icon.png")}
          className="mb-[12px] h-[72px] w-[72px] rounded-[16px]"
        />
        <Text className="mb-[8px] text-[22px] font-inter-bold text-ink">About CMU Maps</Text>
        <Text className="font-sans text-center leading-[22px] text-muted">{aboutDescription}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Report a problem"
          onPress={onReport}
          className="mt-[12px] min-h-[44px] justify-center rounded-[10px] bg-canvas px-[14px] py-[10px]"
        >
          <Text className="text-center text-[13px] font-inter-medium leading-[22px] text-brandDark">
            Shake your device to report a problem.
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            WebBrowser.openBrowserAsync(privacyPolicyUrl).catch(() => undefined);
          }}
          className="mt-[16px] py-[8px]"
        >
          <Text className="font-inter-bold text-greenDark underline">Privacy Policy</Text>
        </Pressable>
        <Text className="mb-[6px] mt-[20px] text-[16px] font-inter-bold text-ink">Credits</Text>
        <Text className="font-sans text-center leading-[22px] text-muted">
          <Text className="font-inter-bold">Developer:</Text> {credits.developer}
        </Text>
        <Text className="font-sans text-center leading-[22px] text-muted">
          <Text className="font-inter-bold">Designer:</Text> {credits.designer}
        </Text>
        <Text className="font-sans mt-[8px] text-center leading-[22px] text-muted">
          <Text className="font-inter-bold">Special Thanks</Text>
          {" to the "}
          <Text
            accessibilityRole="link"
            className="text-greenDark underline"
            onPress={() => {
              WebBrowser.openBrowserAsync("https://cmumaps.com").catch(() => undefined);
            }}
          >
            CMU Maps Web
          </Text>
          {" Team and "}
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
        <Text className="font-sans mt-[16px] text-center leading-[22px] text-muted">
          Made with ❤️ by{" "}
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
    </BottomSheet>
  );
};
