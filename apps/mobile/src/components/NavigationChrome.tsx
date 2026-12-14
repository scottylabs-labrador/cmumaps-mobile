import {
  ArrowUp,
  ArrowUpDown,
  Building,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  CornerUpLeft,
  CornerUpRight,
  Layers,
  LocateFixed,
  MapPin,
  Undo2,
  X,
  Zap,
} from "lucide-react-native";
import type { Instruction } from "@cmumaps/common";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { BottomSheet } from "@/components/BottomSheet";
import { type DistanceUnitPreference, formatTurnDistance } from "@/lib/distance";
import { ROUTE_KINDS, type RouteKind, type RoutePlan, type RouteSummary } from "@/lib/routePlan";
import { theme } from "@/theme";

const DirectionArrowIcon = ({
  action,
  size,
  color,
}: {
  action: string;
  size: number;
  color: string;
}) => {
  const normalized = action.toLowerCase();
  const Icon = normalized.includes("left")
    ? CornerUpLeft
    : normalized.includes("right")
      ? CornerUpRight
      : normalized.includes("back") ||
          normalized.includes("around") ||
          normalized.includes("u-turn")
        ? Undo2
        : ArrowUp;
  return <Icon size={size} color={color} strokeWidth={2.25} />;
};

interface NavHeaderProps {
  src: string;
  startLabel: string;
  endLabel: string;
  userLocationAvailable: boolean;
  editingField: "src" | "dst" | null;
  searchQuery: string;
  onBack: () => void;
  onFocusField: (field: "src" | "dst") => void;
  onChangeQuery: (field: "src" | "dst", value: string) => void;
  onClearStart: () => void;
  onSwap: () => void;
}

export const NavHeader = ({
  src,
  startLabel,
  endLabel,
  userLocationAvailable,
  editingField,
  searchQuery,
  onBack,
  onFocusField,
  onChangeQuery,
  onClearStart,
  onSwap,
}: NavHeaderProps) => (
  <View className="rounded-[16px] bg-paper px-[14px] pb-[14px] pt-[12px] shadow-[0_4px_10px_#000000] [-rn-shadow-opacity:0.14] [-rn-elevation:6]">
    <Pressable
      accessibilityLabel="Back"
      hitSlop={8}
      onPress={onBack}
      className="mb-[10px] flex-row items-center self-start gap-[4px]"
    >
      <ChevronLeft strokeWidth={2} size={18} color={theme.subtle} />
      <Text className="text-[14px] font-inter-semibold text-subtle">Navigation</Text>
    </Pressable>
    <View className="flex-row gap-[10px]">
      <View className="w-[22px] items-center justify-between py-[11px]">
        <LocateFixed
          strokeWidth={2}
          size={18}
          color={src === "user" && !userLocationAvailable ? theme.subtle : theme.brand}
        />
        <View className="items-center gap-[4px]">
          <View className="h-[3.5px] w-[3.5px] rounded-[2px] bg-disabled" />
          <View className="h-[3.5px] w-[3.5px] rounded-[2px] bg-disabled" />
          <View className="h-[3.5px] w-[3.5px] rounded-[2px] bg-disabled" />
        </View>
        <MapPin strokeWidth={2} size={18} color={theme.danger} />
      </View>
      <View className="flex-1 gap-[8px]">
        <View
          className={`h-[40px] flex-row items-center gap-[8px] rounded-[10px] border px-[12px] ${editingField === "src" ? "border-brand" : "border-line"}`}
        >
          <TextInput
            value={editingField === "src" ? searchQuery : startLabel}
            placeholder="Choose start"
            placeholderTextColor={theme.subtle}
            className={`flex-1 py-0 text-[15px] font-inter-medium ${editingField !== "src" && src === "user" ? (userLocationAvailable ? "text-brand" : "text-subtle") : "text-ink"}`}
            onFocus={() => onFocusField("src")}
            onChangeText={(value) => onChangeQuery("src", value)}
          />
          {src || (editingField === "src" && searchQuery.length > 0) ? (
            <Pressable accessibilityLabel="Clear start" onPress={onClearStart} hitSlop={8}>
              <X strokeWidth={2} size={16} color={theme.muted} />
            </Pressable>
          ) : null}
        </View>
        <View
          className={`h-[40px] flex-row items-center gap-[8px] rounded-[10px] border px-[12px] ${editingField === "dst" ? "border-brand" : "border-line"}`}
        >
          <TextInput
            value={editingField === "dst" ? searchQuery : endLabel}
            placeholder="Enter destination"
            placeholderTextColor={theme.subtle}
            className="flex-1 py-0 text-[15px] font-inter-medium text-ink"
            onFocus={() => onFocusField("dst")}
            onChangeText={(value) => onChangeQuery("dst", value)}
          />
          <Pressable accessibilityLabel="Swap start and destination" onPress={onSwap} hitSlop={8}>
            <ArrowUpDown strokeWidth={1.9} size={18} color={theme.muted} />
          </Pressable>
        </View>
      </View>
    </View>
  </View>
);

interface BannerProps {
  instructions: Instruction[];
  distanceUnit: DistanceUnitPreference;
  index: number;
  destinationLabel: string;
  buildingLabel?: string;
  onPrev: () => void;
  onNext: () => void;
}

export const TurnByTurnBanner = ({
  instructions,
  distanceUnit,
  index,
  destinationLabel,
  buildingLabel,
  onPrev,
  onNext,
}: BannerProps) => {
  if (instructions.length === 0) {
    return null;
  }

  const arrived = index >= instructions.length;
  const current = arrived ? null : instructions[index];
  const canPrev = index > 0;

  return (
    <View className="rounded-[20px] shadow-[0_4px_10px_#000000] [-rn-shadow-opacity:0.2] [-rn-elevation:8]">
      <View className={`overflow-hidden rounded-[20px] ${arrived ? "bg-brand" : "bg-green"}`}>
        {arrived ? (
          <View className="items-center px-[20px] py-[18px]">
            <Text className="text-[28px] font-inter-semibold text-white">You have arrived</Text>
            <Text
              className="mt-[4px] text-[16px] font-inter-medium text-white/[0.92]"
              numberOfLines={1}
            >
              Near {destinationLabel}
            </Text>
          </View>
        ) : current ? (
          <View className="flex-row items-center gap-[12px] px-[18px] pb-[14px] pt-[16px]">
            <View className="w-[48px] items-center justify-center">
              <DirectionArrowIcon action={current.action} size={46} color="#ffffff" />
            </View>
            <View className="flex-1">
              <Text
                className="text-[30px] font-inter-semibold leading-[34px] text-white"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {current.distance > 0
                  ? formatTurnDistance(current.distance, distanceUnit)
                  : current.action}
              </Text>
              <Text
                className="mt-[2px] text-[15px] font-inter-medium text-white/[0.92]"
                numberOfLines={2}
              >
                {current.distance > 0 ? current.action : destinationLabel}
              </Text>
            </View>
            {buildingLabel ? (
              <Text
                className="max-w-[108px] text-right text-[18px] font-inter-semibold text-white"
                numberOfLines={2}
              >
                {buildingLabel}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View
          className={`h-[46px] flex-row items-center justify-between px-[18px] ${arrived ? "bg-brandDark" : "bg-greenDark"}`}
        >
          <Pressable
            accessibilityLabel="Previous step"
            disabled={!canPrev}
            onPress={onPrev}
            className={`flex-row items-center gap-[4px] py-[6px] ${!canPrev ? "opacity-[0.35]" : ""}`}
          >
            <ChevronsLeft strokeWidth={2.2} size={17} color="#ffffff" />
            <Text className="text-[15px] font-inter-semibold text-white">Prev</Text>
          </Pressable>
          {!arrived ? (
            <Pressable
              accessibilityLabel="Next step"
              onPress={onNext}
              className="flex-row items-center gap-[4px] py-[6px]"
            >
              <Text className="text-[15px] font-inter-semibold text-white">Next</Text>
              <ChevronsRight strokeWidth={2.2} size={17} color="#ffffff" />
            </Pressable>
          ) : (
            <View />
          )}
        </View>
      </View>
    </View>
  );
};

interface StepsSheetProps {
  visible: boolean;
  plan: RoutePlan;
  distanceUnit: DistanceUnitPreference;
  summary?: RouteSummary | null;
  index: number;
  destinationLabel: string;
  onSelectStep: (index: number) => void;
  onClose: () => void;
  onEnd: () => void;
}

export const StepsSheet = ({
  visible,
  plan,
  distanceUnit,
  summary,
  index,
  destinationLabel,
  onSelectStep,
  onClose,
  onEnd,
}: StepsSheetProps) => {
  const { height } = useWindowDimensions();
  const instructions = plan.activeRoute?.instructions ?? [];
  const arrived = instructions.length > 0 && index >= instructions.length;
  const current = arrived ? null : instructions[index];
  const stats = summary === undefined ? plan.summary : summary;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView>
        <View className="flex-1 justify-end bg-black/[0.32]">
          <Pressable className="flex-1" onPress={onClose} />
          <BottomSheet
            mode="dismiss"
            visible={visible}
            onClose={onClose}
            className="overflow-hidden rounded-t-[20px] bg-paper pb-[24px]"
            style={{ maxHeight: Math.round(height * 0.8) }}
            dragHandle={
              <View className="items-center py-[10px]" accessibilityRole="adjustable">
                <View className="h-[5px] w-[50px] rounded-[3px] bg-[#8e8e8e]" />
              </View>
            }
          >
            <View
              className={`mx-[14px] rounded-[14px] px-[16px] py-[14px] ${arrived ? "bg-brand" : "bg-green"}`}
            >
              <View className="flex-row items-center gap-[12px]">
                {arrived ? (
                  <View className="flex-1">
                    <Text className="text-[22px] font-inter-semibold text-white">
                      You have arrived
                    </Text>
                    <Text
                      className="font-sans mt-[2px] text-[14px] text-white/[0.92]"
                      numberOfLines={1}
                    >
                      Near {destinationLabel}
                    </Text>
                  </View>
                ) : current ? (
                  <>
                    <DirectionArrowIcon action={current.action} size={34} color="#ffffff" />
                    <View className="flex-1">
                      <Text
                        className="text-[22px] font-inter-semibold text-white"
                        numberOfLines={1}
                      >
                        {current.distance > 0
                          ? formatTurnDistance(current.distance, distanceUnit)
                          : current.action}
                      </Text>
                      <Text
                        className="font-sans mt-[2px] text-[14px] text-white/[0.92]"
                        numberOfLines={2}
                      >
                        {current.distance > 0 ? current.action : destinationLabel}
                      </Text>
                    </View>
                  </>
                ) : null}
              </View>
            </View>

            <ScrollView className="mt-[8px] grow-0" contentContainerClassName="px-[18px] py-[6px]">
              {instructions.map((step, stepIdx) => {
                const completed = stepIdx < index;
                const active = stepIdx === index;
                const iconColor = active ? theme.green : completed ? theme.subtle : theme.ink;
                return (
                  <View key={`${step.nodeId}-${stepIdx}`}>
                    {active && stepIdx > 0 ? (
                      <View className="my-[4px] h-[2px] rounded-[1px] bg-green" />
                    ) : null}
                    <Pressable
                      className="flex-row items-center gap-[14px] border-b-hairline border-b-[#eeeeee] py-[13px]"
                      onPress={() => {
                        onSelectStep(stepIdx);
                        onClose();
                      }}
                    >
                      <View className="w-[26px] items-center">
                        <DirectionArrowIcon action={step.action} size={22} color={iconColor} />
                      </View>
                      <View className="flex-1 gap-[2px]">
                        <Text
                          className={`text-[15px] ${active ? "font-inter-semibold text-green" : completed ? "font-inter-medium text-subtle" : "font-inter-medium text-ink"}`}
                        >
                          {step.action}
                        </Text>
                        {step.distance > 0 ? (
                          <Text
                            className={`font-sans text-[13px] ${completed ? "text-subtle" : "text-muted"}`}
                          >
                            {formatTurnDistance(step.distance, distanceUnit)}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  </View>
                );
              })}
              <Pressable
                className="flex-row items-center gap-[14px] border-b-hairline border-b-[#eeeeee] py-[13px]"
                onPress={() => {
                  onSelectStep(instructions.length);
                  onClose();
                }}
              >
                <View className="w-[26px] items-center">
                  <MapPin strokeWidth={2} size={20} color={arrived ? theme.brand : theme.danger} />
                </View>
                <View className="flex-1 gap-[2px]">
                  <Text
                    className={`text-[15px] ${arrived ? "font-inter-semibold text-brand" : "font-inter-medium text-ink"}`}
                  >
                    Arrive at {destinationLabel}
                  </Text>
                </View>
              </Pressable>
            </ScrollView>

            <View className="flex-row items-center justify-between gap-[12px] border-t border-t-[#eeeeee] px-[18px] pt-[14px]">
              <View className="flex-1 flex-row items-center justify-between pr-[4px]">
                {stats ? (
                  <>
                    <Stat value={stats.arrival} label="arrival" />
                    <Stat value={String(stats.minutes)} label="min" />
                    <Stat value={stats.distanceValue} label={stats.distanceUnit} />
                  </>
                ) : null}
              </View>
              <Pressable
                onPress={() => {
                  onClose();
                  onEnd();
                }}
                className="min-w-[82px] items-center rounded-[100px] bg-danger px-[22px] py-[11px]"
              >
                <Text className="text-[18px] font-inter-semibold text-white">End</Text>
              </Pressable>
            </View>
          </BottomSheet>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
};

interface NavPanelProps {
  plan: RoutePlan;
  summary?: RouteSummary | null;
  navigating: boolean;
  closing?: boolean;
  onSelect: (route: RouteKind) => void;
  onGo: () => void;
  onEnd: () => void;
  onClose?: () => void;
  onOpenSteps?: () => void;
}

export const NavPanel = ({
  plan,
  summary,
  navigating,
  closing = false,
  onSelect,
  onGo,
  onEnd,
  onClose,
  onOpenSteps,
}: NavPanelProps) => {
  const stats = navigating && summary !== undefined ? summary : plan.summary;
  const ready = plan.canGo && Boolean(plan.summary);

  if (navigating) {
    return (
      <View className="items-stretch" pointerEvents="box-none">
        {onOpenSteps && !closing ? (
          <Pressable
            accessibilityLabel="Show all steps"
            onPress={onOpenSteps}
            className="mb-[12px] mr-[16px] h-[48px] w-[48px] items-center justify-center self-end rounded-[24px] bg-green shadow-[0_4px_8px_#000000] [-rn-shadow-opacity:0.22] [-rn-elevation:6]"
          >
            <Layers strokeWidth={1.9} size={22} color="#ffffff" />
          </Pressable>
        ) : null}
        <BottomSheet
          mode="static"
          closing={closing}
          onClose={onClose}
          className="mx-[14px] mb-[22px] flex-row items-center justify-between gap-[12px] rounded-[14px] bg-paper px-[16px] py-[14px] shadow-[0_4px_10px_#000000] [-rn-shadow-opacity:0.16] [-rn-elevation:8]"
        >
          <View className="flex-1 flex-row items-center justify-between pr-[4px]">
            {stats ? (
              <>
                <Stat value={stats.arrival} label="arrival" />
                <Stat value={String(stats.minutes)} label="min" />
                <Stat value={stats.distanceValue} label={stats.distanceUnit} />
              </>
            ) : null}
          </View>
          <Pressable
            onPress={onEnd}
            className="min-w-[82px] items-center rounded-[100px] bg-danger px-[22px] py-[11px]"
          >
            <Text className="text-[18px] font-inter-semibold text-white">End</Text>
          </Pressable>
        </BottomSheet>
      </View>
    );
  }

  return (
    <BottomSheet
      mode="static"
      closing={closing}
      onClose={onClose}
      className="mx-[14px] mb-[22px] rounded-[14px] shadow-[0_4px_10px_#000000] [-rn-shadow-opacity:0.16] [-rn-elevation:8]"
    >
      <View className="overflow-hidden rounded-[14px] bg-paper">
        <View className="flex-row gap-[8px] bg-canvas px-[14px] py-[10px]">
          {ROUTE_KINDS.map((kind) => {
            const available = plan.availableKinds.includes(kind) && ready;
            const active = kind === plan.selectedKind && available;
            const tint = active ? theme.brandDark : available ? theme.ink : theme.subtle;
            return (
              <Pressable
                key={kind}
                disabled={!available}
                onPress={() => onSelect(kind)}
                className={`min-w-[82px] items-center gap-[4px] rounded-[11px] px-[14px] py-[8px] ${active ? "bg-chip" : ""}`}
              >
                {kind === "Fastest" ? (
                  <Zap strokeWidth={1.9} size={18} color={tint} />
                ) : (
                  <Building strokeWidth={1.8} size={18} color={tint} />
                )}
                <Text
                  className={`text-[13px] font-inter-semibold ${active ? "text-brandDark" : available ? "text-ink" : "text-subtle"}`}
                >
                  {kind === "Inside" ? "Indoor" : "Fastest"}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View className="flex-row items-center justify-between gap-[12px] bg-paper px-[16px] py-[16px]">
          <View className="flex-1 flex-row items-center justify-between pr-[4px]">
            {ready && stats ? (
              <>
                <Stat value={stats.arrival} label="arrival" />
                <Stat value={String(stats.minutes)} label="min" />
                <Stat value={stats.distanceValue} label={stats.distanceUnit} />
              </>
            ) : (
              <Text className="flex-1 text-[18px] font-inter-semibold text-muted" numberOfLines={2}>
                {plan.error || "Path unavailable"}
              </Text>
            )}
          </View>
          <Pressable
            onPress={onGo}
            className={`min-w-[82px] items-center rounded-[100px] px-[22px] py-[11px] ${ready ? "bg-green" : "bg-disabled"}`}
            disabled={!ready}
          >
            <Text className="text-[18px] font-inter-semibold text-white">Go</Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
  );
};

const Stat = ({ value, label }: { value: string; label: string }) => (
  <View className="shrink items-center">
    <Text
      className="text-[21px] font-inter-semibold text-ink"
      numberOfLines={1}
      adjustsFontSizeToFit
    >
      {value}
    </Text>
    <Text className="font-sans mt-[2px] text-[13px] text-muted">{label}</Text>
  </View>
);
