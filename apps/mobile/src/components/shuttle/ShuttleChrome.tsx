import { Check, ChevronDown, ChevronRight, ChevronUp, Minus, Plus } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, ScrollView, Text, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { useShuttleWeek, type ShuttleRoute } from "@/api/client";
import { BottomSheet } from "@/components/BottomSheet";
import { SearchBar } from "@/components/SearchBar";
import { shiftShuttleDate, shuttleMonday, shuttleToday } from "@/lib/shuttleSession";
import { theme } from "@/theme";
import { ShuttleSchedule } from "./ShuttleSchedule";

export const ShuttleSwatch = ({ color }: { color: string | null }) => (
  <View
    className="mr-3 h-3 w-3 shrink-0 rounded-full border border-black/25"
    style={{ backgroundColor: color ?? "#0a6b94" }}
  />
);

export const ShuttleMessage = ({ text, retry }: { text: string; retry?: () => void }) => (
  <View className="flex-row items-center justify-between gap-3 px-4 py-3">
    <Text className="flex-1 font-sans text-[14px] text-muted">{text}</Text>
    {retry ? (
      <Pressable accessibilityRole="button" onPress={retry} hitSlop={8}>
        <Text className="font-inter-semibold text-[#0a6b94]">Retry</Text>
      </Pressable>
    ) : null}
  </View>
);

export function ShuttleSearch({
  top,
  availableHeight,
  query,
  onQuery,
  onBack,
  searching,
  previewing,
  onBrowse,
  routes,
  added,
  expanded,
  onToggle,
  onRemove,
  onSelect,
  notice,
  networkError,
  stackError,
  pending,
  onNetworkRetry,
  onStackRetry,
}: {
  top: number;
  availableHeight: number;
  query: string;
  onQuery: (value: string) => void;
  onBack: () => void;
  searching: boolean;
  previewing: boolean;
  onBrowse: () => void;
  routes: readonly ShuttleRoute[];
  added: readonly ShuttleRoute[];
  expanded: boolean;
  onToggle: () => void;
  onRemove: (id: string) => void;
  onSelect: (id: string) => void;
  notice: boolean;
  networkError: boolean;
  stackError: boolean;
  pending: boolean;
  onNetworkRetry: () => void;
  onStackRetry: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", ({ endCoordinates }) =>
      setKeyboardHeight(endCoordinates.height),
    );
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const filter = query.trim().toLocaleLowerCase();
  const matching = routes.filter((route) =>
    `${route.name} ${route.longName}`.toLocaleLowerCase().includes(filter),
  );
  return (
    <View pointerEvents="box-none" className="absolute left-4 right-4 z-20 gap-2" style={{ top }}>
      <SearchBar
        value={searching ? query : ""}
        placeholder="Search shuttle routes"
        focused={focused}
        showBack
        onFocus={() => {
          setFocused(true);
          onBrowse();
        }}
        onBlur={() => setFocused(false)}
        onChangeText={(value) => {
          onBrowse();
          onQuery(value);
        }}
        onClear={() => onQuery("")}
        onBack={onBack}
      />
      {networkError ? (
        <View className="rounded-2xl bg-paper">
          <ShuttleMessage text="Shuttle routes unavailable" retry={onNetworkRetry} />
        </View>
      ) : null}
      {stackError ? (
        <View className="rounded-2xl bg-paper">
          <ShuttleMessage text="Could not sync added routes on this device" retry={onStackRetry} />
        </View>
      ) : null}
      {searching && !networkError ? (
        <ScrollView
          keyboardShouldPersistTaps="always"
          className="rounded-2xl bg-paper"
          style={{ maxHeight: Math.max(80, availableHeight - keyboardHeight) }}
        >
          {matching.map((route) => (
            <Pressable
              key={route.id}
              accessibilityRole="button"
              onPress={() => onSelect(route.id)}
              className="min-h-[50px] flex-row items-center border-b border-black/10 px-4 py-2"
            >
              <ShuttleSwatch color={route.color} />
              <View className="flex-1">
                <Text className="font-inter-semibold text-[15px] text-ink">{route.name}</Text>
                {route.longName !== route.name ? (
                  <Text className="font-sans text-[12px] text-muted">{route.longName}</Text>
                ) : null}
              </View>
              <ChevronRight size={16} color={theme.muted} />
            </Pressable>
          ))}
          {matching.length === 0 ? (
            <ShuttleMessage text={pending ? "Loading shuttle routes…" : "No matching routes"} />
          ) : null}
        </ScrollView>
      ) : !searching && !previewing && !networkError ? (
        <View className="rounded-2xl bg-paper">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={onToggle}
            className="min-h-[44px] flex-row items-center justify-between px-4"
          >
            <Text className="font-inter-semibold text-[14px] text-ink">
              {pending
                ? "Loading added routes…"
                : added.length
                  ? `Added routes (${added.length})`
                  : "No added routes"}
            </Text>
            {expanded ? (
              <ChevronUp size={18} color={theme.muted} />
            ) : (
              <ChevronDown size={18} color={theme.muted} />
            )}
          </Pressable>
          {expanded && added.length > 0 ? (
            <ScrollView
              className="border-t border-black/10"
              style={{ maxHeight: Math.min(312, availableHeight - 44) }}
            >
              {added.map((route) => (
                <View key={route.id} className="min-h-[44px] flex-row items-center pl-4 pr-2">
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onSelect(route.id)}
                    className="min-h-[44px] flex-1 flex-row items-center"
                  >
                    <ShuttleSwatch color={route.color} />
                    <Text className="flex-1 font-sans text-[14px] text-ink">{route.name}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${route.name}`}
                    onPress={() => onRemove(route.id)}
                    className="h-[44px] w-[44px] items-center justify-center"
                  >
                    <Minus size={17} color={theme.muted} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
      {notice && !searching && !networkError ? (
        <View className="self-start rounded-full bg-paper px-3 py-2">
          <Text className="font-sans text-[12px] text-muted">Live updates unavailable</Text>
        </View>
      ) : null}
    </View>
  );
}

export function ShuttleRouteCard({
  route,
  account,
  foreground,
  now,
  timezone,
  top,
  bottom,
  windowHeight,
  added,
  canAdd,
  saveError,
  onAdd,
  onRetrySave,
  onClose,
}: {
  route: ShuttleRoute;
  account: string;
  foreground: boolean;
  now: number;
  timezone: string;
  top: number;
  bottom: number;
  windowHeight: number;
  added: boolean;
  canAdd: boolean;
  saveError: boolean;
  onAdd: () => void;
  onRetrySave: () => void;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const today = shuttleToday(now, timezone);
  const [selectedDate, setSelectedDate] = useState(today);
  const weekStart = shuttleMonday(selectedDate);
  const height = useSharedValue(0);
  const collapsed = (saveError ? 164 : 114) + bottom;
  const maxHeight = Math.max(collapsed, Math.min(windowHeight * 0.74, windowHeight - top - 64));
  const week = useShuttleWeek(account, route.id, weekStart, foreground && expanded);
  return (
    <BottomSheet
      className="absolute bottom-0 left-0 right-0 z-[19] overflow-hidden rounded-t-[28px] bg-paper"
      style={{ paddingBottom: bottom }}
      mode="snap"
      sheet={expanded ? "expanded" : "collapsed"}
      heights={{ collapsed, default: maxHeight, expanded: maxHeight }}
      snaps={["collapsed", "expanded"]}
      height={height}
      onChange={(sheet) => setExpanded(sheet !== "collapsed")}
      onClose={onClose}
      dragHandle={
        <Pressable
          collapsable={false}
          accessibilityRole="button"
          accessibilityLabel={expanded ? "Collapse schedule" : "Expand schedule"}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          className="h-[40px] items-center justify-center"
        >
          <View className="h-[4px] w-[36px] rounded-full bg-black/25" />
        </Pressable>
      }
    >
      <View className="min-h-[65px] flex-row items-center gap-2 px-4 pb-3">
        <ShuttleSwatch color={route.color} />
        <View className="flex-1">
          <Text className="font-inter-semibold text-[19px] text-ink">{route.name}</Text>
          {route.name !== route.longName ? (
            <Text numberOfLines={2} className="font-sans text-[13px] text-muted">
              {route.longName}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={added ? "Route added" : `Add ${route.name}`}
          accessibilityState={{ disabled: added || !canAdd }}
          disabled={added || !canAdd}
          onPress={onAdd}
          className="min-h-[44px] flex-row items-center gap-2 rounded-full bg-[#e7f5fa] px-4"
        >
          {added ? <Check size={18} color="#0a6b94" /> : <Plus size={18} color="#0a6b94" />}
          <Text className="font-inter-semibold text-[14px] text-[#0a6b94]">
            {added ? "Added" : "Add"}
          </Text>
        </Pressable>
      </View>
      {saveError ? <ShuttleMessage text="Could not sync added routes" retry={onRetrySave} /> : null}
      {expanded ? (
        <View className="min-h-0 flex-1 px-4">
          <ShuttleSchedule
            days={week.data?.days}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            weekStart={weekStart}
            onChangeWeek={(delta) => setSelectedDate((date) => shiftShuttleDate(date, delta * 7))}
            routeName={route.name}
            error={week.isError}
            onRetry={() => {
              void week.refetch();
            }}
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}
