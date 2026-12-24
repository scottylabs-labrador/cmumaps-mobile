import { Children, isValidElement } from "react";
import { expect, test, vi } from "vite-plus/test";
import { ShuttleSchedule, ShuttleWeekPicker } from "./ShuttleSchedule";

const gesture = vi.hoisted(() => ({
  attach: vi.fn<(handlers: { onDeactivate: (event: Swipe) => void }) => void>(),
}));

type Swipe = { translationX: number; canceled: boolean };

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useMemo: <T,>(factory: () => T) => factory(),
}));
vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  FlatList: "FlatList",
  Pressable: "Pressable",
  Text: "Text",
  View: "View",
}));
vi.mock("lucide-react-native", () => ({
  ChevronLeft: "ChevronLeft",
  ChevronRight: "ChevronRight",
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureDetector: "GestureDetector",
  usePanGesture: gesture.attach,
}));
vi.mock("react-native-worklets", () => ({
  scheduleOnRN: <T,>(callback: (arg: T) => void, arg: T) => callback(arg),
}));

type ElementProps = {
  children?: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean };
  onPress?: () => void;
  data?: { kind: string }[];
};

function findElement(
  element: React.ReactNode,
  matches: (props: ElementProps) => boolean,
): ElementProps | undefined {
  if (!isValidElement<ElementProps>(element)) return undefined;
  if (matches(element.props)) return element.props;
  for (const child of Children.toArray(element.props.children)) {
    const result = findElement(child, matches);
    if (result) return result;
  }
}

const scheduleProps = {
  selectedDate: "2026-12-24",
  weekStart: "2026-12-21",
  days: [{ date: "2026-12-24", departures: [], frequencies: [], hasService: false }],
  routeName: "AB Route",
};

test("a date with no service is announced, remains selectable, and shows one no-service row", () => {
  const onSelectDate = vi.fn();
  const onChangeWeek = vi.fn();
  const picker = ShuttleWeekPicker({ ...scheduleProps, onSelectDate, onChangeWeek });
  const date = findElement(
    picker,
    (props) => props.accessibilityLabel?.includes("Thursday, December 24, No service") === true,
  );
  expect(date?.accessibilityState).toEqual({ selected: true });
  date?.onPress?.();
  expect(onSelectDate).toHaveBeenCalledWith(scheduleProps.selectedDate);

  const schedule = ShuttleSchedule({ ...scheduleProps, onSelectDate, onChangeWeek });
  expect(findElement(schedule, (props) => props.data !== undefined)?.data).toEqual([
    { kind: "noService" },
  ]);
});

test("swipes change weeks in both directions without responding to a short or canceled gesture", () => {
  const onChangeWeek = vi.fn();
  ShuttleWeekPicker({ ...scheduleProps, onSelectDate: vi.fn(), onChangeWeek });
  const swipe = gesture.attach.mock.lastCall?.[0].onDeactivate;
  swipe?.({ translationX: -25, canceled: false });
  swipe?.({ translationX: -80, canceled: true });
  expect(onChangeWeek).not.toHaveBeenCalled();
  swipe?.({ translationX: -80, canceled: false });
  swipe?.({ translationX: 80, canceled: false });
  expect(onChangeWeek.mock.calls).toEqual([[1], [-1]]);
});
