import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useMemo } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { theme } from "../../theme";
import {
  type ShuttleScheduleDays,
  formatShuttleScheduleDate,
  formatShuttleScheduleTime,
  getShuttleScheduleRows,
  getShuttleWeekDates,
  hasShuttleDepartures,
} from "./shuttleScheduleRows";

interface ShuttleWeekPickerProps {
  days: ShuttleScheduleDays | undefined;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  weekStart: string;
  onChangeWeek: (delta: number) => void;
}

interface ShuttleScheduleProps extends ShuttleWeekPickerProps {
  routeName: string;
  error?: boolean;
  onRetry?: () => void;
}

const captionStyle = "text-center font-inter-semibold text-[14px] leading-[20px] text-ink";
const rowTextStyle = "font-sans text-[14px] leading-[20px] text-ink";
const headerTextStyle = "font-inter-semibold text-[14px] leading-[20px] text-ink";

function WeekControl({ delta, onPress }: { delta: -1 | 1; onPress: (delta: number) => void }) {
  const Icon = delta < 0 ? ChevronLeft : ChevronRight;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={delta < 0 ? "Previous week" : "Next week"}
      className="min-h-[44px] min-w-[44px] items-center justify-center rounded-full active:bg-black/5"
      onPress={() => onPress(delta)}
    >
      <Icon size={18} color={theme.muted} />
    </Pressable>
  );
}

export function ShuttleWeekPicker({
  days,
  selectedDate,
  onSelectDate,
  weekStart,
  onChangeWeek,
}: ShuttleWeekPickerProps) {
  const dates = useMemo(() => getShuttleWeekDates(weekStart), [weekStart]);
  const swipe = usePanGesture({
    activeOffsetX: [-20, 20],
    failOffsetY: [-16, 16],
    onDeactivate: ({ translationX, canceled }) => {
      "worklet";
      if (!canceled && Math.abs(translationX) >= 36) {
        scheduleOnRN(onChangeWeek, translationX < 0 ? 1 : -1);
      }
    },
  });

  return (
    <GestureDetector gesture={swipe}>
      <View
        collapsable={false}
        className="rounded-[12px] bg-canvas px-[10px] pt-[14px]"
        style={{
          boxShadow: "0px 2px 6px #00000033",
        }}
      >
        <View className="mx-auto w-full max-w-[350px] flex-row items-start">
          {dates.map(({ date, weekday, dayOfMonth, label }) => {
            const day = days?.find((item) => item.date === date);
            const noService = day !== undefined && !hasShuttleDepartures(day);
            const selected = date === selectedDate;
            const dayText = noService ? "text-muted" : "text-ink";
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityLabel={noService ? `${label}, No service` : label}
                accessibilityState={{ selected }}
                className="min-h-[58px] flex-1 items-center gap-[6px]"
                onPress={() => onSelectDate(date)}
              >
                <Text className={`font-inter-semibold text-[14px] leading-[20px] ${dayText}`}>
                  {weekday}
                </Text>
                <View
                  className={`min-h-[36px] min-w-[36px] items-center justify-center rounded-full ${selected ? (noService ? "bg-muted" : "bg-brand") : ""}`}
                >
                  <Text
                    className={`font-inter-semibold text-[14px] leading-[20px] ${selected ? "text-paper" : dayText}`}
                  >
                    {dayOfMonth}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
        <View className="flex-row items-start justify-between">
          <WeekControl delta={-1} onPress={onChangeWeek} />
          <Text accessibilityLiveRegion="polite" className={`${captionStyle} flex-1 pt-[6px]`}>
            {formatShuttleScheduleDate(selectedDate)}
          </Text>
          <WeekControl delta={1} onPress={onChangeWeek} />
        </View>
      </View>
    </GestureDetector>
  );
}

export function ShuttleSchedule({
  days,
  selectedDate,
  onSelectDate,
  weekStart,
  onChangeWeek,
  routeName,
  error = false,
  onRetry,
}: ShuttleScheduleProps) {
  const day = days?.find((item) => item.date === selectedDate);
  const rows = useMemo(() => (day ? getShuttleScheduleRows(day) : undefined), [day]);

  return (
    <View className="min-h-0 flex-1 gap-[12px]">
      <ShuttleWeekPicker
        days={days}
        selectedDate={selectedDate}
        onSelectDate={onSelectDate}
        weekStart={weekStart}
        onChangeWeek={onChangeWeek}
      />
      {rows ? (
        <View className="min-h-0 flex-1 overflow-hidden rounded-[12px] border border-line">
          <View className="flex-row gap-[12px] border-b border-line bg-canvas px-[12px] py-[8px]">
            <Text accessibilityRole="header" className={`${headerTextStyle} w-[55%]`}>
              Time
            </Text>
            <Text accessibilityRole="header" className={`${headerTextStyle} flex-1`}>
              Route
            </Text>
          </View>
          <FlatList
            key={selectedDate}
            className="flex-1"
            data={rows}
            nestedScrollEnabled
            keyExtractor={(row, index) => `${row.kind}-${index}`}
            ItemSeparatorComponent={() => <View className="border-b border-line" />}
            renderItem={({ item }) => {
              if (item.kind === "gap" || item.kind === "noService") {
                return (
                  <View className="bg-canvas px-[12px] py-[8px]">
                    <Text className="text-center font-inter-medium text-[14px] leading-[20px] text-muted">
                      No service
                    </Text>
                  </View>
                );
              }
              return (
                <View className="flex-row items-start gap-[12px] px-[12px] py-[8px]">
                  <View className="w-[55%]">
                    {item.kind === "departure" ? (
                      <Text className={rowTextStyle}>{formatShuttleScheduleTime(item.time)}</Text>
                    ) : (
                      <>
                        <Text className={rowTextStyle}>
                          {formatShuttleScheduleTime(item.start)} to{" "}
                          {formatShuttleScheduleTime(item.end)}
                        </Text>
                        <Text className="font-sans text-[13px] leading-[18px] text-muted">
                          About every {Math.max(1, Math.round(item.headway / 60))} min
                        </Text>
                      </>
                    )}
                  </View>
                  <Text className={`${rowTextStyle} flex-1`}>{routeName}</Text>
                </View>
              );
            }}
          />
        </View>
      ) : error ? (
        <View className="items-center">
          <Text accessibilityLiveRegion="polite" className={rowTextStyle}>
            Schedule unavailable
          </Text>
          {onRetry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry loading the schedule"
              className="min-h-[44px] justify-center px-[12px]"
              onPress={onRetry}
            >
              <Text className="font-inter-semibold text-[14px] leading-[20px] text-brandDark">
                Retry
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View className="items-center gap-[8px]">
          <ActivityIndicator color={theme.brand} />
          <Text accessibilityLiveRegion="polite" className={rowTextStyle}>
            Loading schedule
          </Text>
        </View>
      )}
    </View>
  );
}
