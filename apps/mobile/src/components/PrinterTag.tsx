import { Printer } from "lucide-react-native";
import { Pressable, Text } from "react-native";

const tagInk = "#0a6b94";

export const PrinterTag = ({ onPress }: { onPress: () => void }) => (
  <Pressable
    accessibilityRole="button"
    onPress={onPress}
    hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
    className="h-[32px] flex-row items-center gap-[6px] self-start rounded-[4px] bg-[#e7f5fa] px-[10px] shadow-[0_2px_4px_#000000] [-rn-elevation:2] [-rn-shadow-opacity:0.14]"
  >
    <Printer size={20} color={tagInk} />
    <Text className="font-inter-semibold text-[14px] leading-[20px] text-[#0a6b94]">Printers</Text>
  </Pressable>
);
