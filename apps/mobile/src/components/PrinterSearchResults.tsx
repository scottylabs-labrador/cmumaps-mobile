import {
  type GeoCoordinate,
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
import { Pressable, ScrollView, Text, View } from "react-native";
import type { CampusTarget } from "@/lib/campusTarget";
import { theme } from "@/theme";
import { SearchResultsList, searchResultsCardClassName } from "./SearchResultsList";

const capabilityInk = {
  selected: "#0a6b94",
  idle: theme.ink,
} as const;

const capabilityIcons = {
  blackAndWhite: SquareKanban,
  color: PaintBucket,
  tabloid: Expand,
  copyAndScan: ScanText,
  duplex: Copy,
} as const satisfies Record<PrinterCapability, LucideIcon>;

const capabilityChipClass = (selected: boolean) =>
  selected
    ? "h-[32px] flex-row items-center gap-[6px] rounded-[4px] bg-[#e7f5fa] px-[10px]"
    : "h-[32px] flex-row items-center gap-[6px] rounded-[4px] border border-line bg-paper px-[10px]";

const capabilityChipLabelClass = (selected: boolean) =>
  selected
    ? "font-inter-semibold text-[14px] leading-[20px] text-[#0a6b94]"
    : "font-inter-semibold text-[14px] leading-[20px] text-ink";

interface Props {
  userPosition?: GeoCoordinate | null;
  filters: readonly PrinterCapability[];
  onToggleCapability: (capability: PrinterCapability) => void;
  pickingWaypoint: boolean;
  onSelectTarget: (target: CampusTarget) => void;
  onPickWaypoint: (token: string) => void;
}

const CapabilityFilters = ({
  filters,
  onToggleCapability,
}: {
  filters: readonly PrinterCapability[];
  onToggleCapability: (capability: PrinterCapability) => void;
}) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    keyboardShouldPersistTaps="handled"
    className="shrink-0 border-b-hairline border-line"
    contentContainerClassName="flex-row gap-[8px] px-[16px] py-[8px]"
  >
    {printerCapabilities.map((capability) => {
      const selected = filters.includes(capability);
      const Icon = capabilityIcons[capability];
      return (
        <Pressable
          key={capability}
          accessibilityRole="button"
          accessibilityState={{ selected }}
          onPress={() => onToggleCapability(capability)}
          className={capabilityChipClass(selected)}
        >
          <Icon
            size={20}
            strokeWidth={1.9}
            color={selected ? capabilityInk.selected : capabilityInk.idle}
          />
          <Text className={capabilityChipLabelClass(selected)}>
            {printerCapabilityLabels[capability]}
          </Text>
        </Pressable>
      );
    })}
  </ScrollView>
);

export const PrinterSearchResults = ({
  userPosition = null,
  filters,
  onToggleCapability,
  pickingWaypoint,
  onSelectTarget,
  onPickWaypoint,
}: Props) => (
  <View className={searchResultsCardClassName}>
    <CapabilityFilters filters={filters} onToggleCapability={onToggleCapability} />
    <SearchResultsList
      query="printer"
      userPosition={userPosition}
      printerFilters={filters}
      keepChrome
      pickingWaypoint={pickingWaypoint}
      onSelectTarget={onSelectTarget}
      onPickWaypoint={onPickWaypoint}
    />
  </View>
);
