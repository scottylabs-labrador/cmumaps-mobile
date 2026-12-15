import {
  type PrinterCapability,
  printerCapabilities,
  printerCapabilityLabels,
} from "@cmumaps/common";
import {
  Copy,
  Expand,
  PaintBucket,
  ScanText,
  SquareKanban,
  type LucideIcon,
} from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { theme } from "@/theme";

const capabilityInk = {
  selected: theme.brandDark,
  idle: theme.ink,
} as const;

export const capabilityIcons = {
  blackAndWhite: SquareKanban,
  color: PaintBucket,
  tabloid: Expand,
  copyAndScan: ScanText,
  duplex: Copy,
} as const satisfies Record<PrinterCapability, LucideIcon>;

const chipClass = (selected: boolean) =>
  selected
    ? "h-[32px] flex-row items-center gap-[6px] rounded-[4px] bg-[#e7f5fa] px-[10px]"
    : "h-[32px] flex-row items-center gap-[6px] rounded-[4px] border border-line bg-paper px-[10px]";

const chipLabelClass = (selected: boolean) =>
  selected
    ? "font-inter-semibold text-[14px] leading-[20px] text-[#0a6b94]"
    : "font-inter-semibold text-[14px] leading-[20px] text-ink";

export const PrinterCapabilityChip = ({
  capability,
  selected,
  onPress,
}: {
  capability: PrinterCapability;
  selected: boolean;
  onPress?: () => void;
}) => {
  const Icon = capabilityIcons[capability];
  const label = printerCapabilityLabels[capability];
  const content = (
    <>
      <Icon
        size={20}
        strokeWidth={1.9}
        color={selected ? capabilityInk.selected : capabilityInk.idle}
      />
      <Text className={chipLabelClass(selected)}>{label}</Text>
    </>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={onPress}
        className={chipClass(selected)}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View accessibilityRole="text" accessibilityLabel={label} className={chipClass(selected)}>
      {content}
    </View>
  );
};

/** Brand-style tags for the capabilities a printer supports. */
export const PrinterCapabilityTags = ({
  capabilities,
}: {
  capabilities: Record<PrinterCapability, boolean>;
}) => {
  const active = printerCapabilities.filter((key) => capabilities[key]);
  if (active.length === 0) {
    return <Text className="font-sans text-[15px] text-ink">No capabilities listed</Text>;
  }

  return (
    <View className="flex-row flex-wrap gap-[8px]">
      {active.map((capability) => (
        <PrinterCapabilityChip key={capability} capability={capability} selected />
      ))}
    </View>
  );
};
