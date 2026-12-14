import { isValidElement } from "react";
import { makeMutable } from "react-native-reanimated";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { BottomSheet } from "./BottomSheet";

const gesture = vi.hoisted(() => ({
  attach: vi.fn(),
  spring: vi.fn((toValue: number, _config: unknown) => toValue),
  timing: vi.fn((toValue: number, _config: unknown, finish: (finished: boolean) => void) => {
    gesture.finish = finish;
    return toValue;
  }),
  finish: undefined as ((finished: boolean) => void) | undefined,
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useLayoutEffect: (effect: () => void) => effect(),
  // Direct component calls have no dispatcher; keep a mutable box instead.
  useRef: <T,>(value: T) => ({ current: value }),
}));
vi.mock("react-native", () => ({
  View: "View",
  useWindowDimensions: () => ({ height: 800 }),
}));
vi.mock("react-native-gesture-handler", () => ({
  GestureDetector: "GestureDetector",
  usePanGesture: gesture.attach,
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: "AnimatedView" },
  cancelAnimation: vi.fn(),
  makeMutable: (value: number) => ({ value }),
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: (style: () => unknown) => style(),
  withSpring: gesture.spring,
  withTiming: gesture.timing,
}));
vi.mock("react-native-worklets", () => ({
  scheduleOnRN: <Args extends unknown[]>(callback: (...args: Args) => void, ...args: Args) =>
    callback(...args),
}));

// Render the draggable child with mocked native hooks so we can drive the callbacks directly.
const renderDismiss = (
  onClose: () => void,
  handleOnly = false,
  visible = true,
  dismissLikeCollapsed = false,
) => {
  return renderDraggable({
    mode: "dismiss",
    visible,
    onClose,
    dismissLikeCollapsed,
    dragHandle: handleOnly ? "handle" : undefined,
    children: "body",
  });
};

const renderDraggable = (props: Parameters<typeof BottomSheet>[0]) => {
  const sheet = BottomSheet(props);
  // The mode selects DraggableSheet, a function component.
  if (typeof sheet.type !== "function") throw new Error("Expected a draggable sheet");
  const element: unknown = sheet.type(sheet.props);
  if (!isValidElement<{ children: unknown }>(element))
    throw new Error("Expected the sheet surface");
  return element;
};

const dragDown = (translationY = 120, velocityY = 0, canceled = false) => {
  const handlers = gesture.attach.mock.lastCall?.[0];
  handlers.onActivate();
  handlers.onUpdate({ translationY });
  handlers.onDeactivate({ translationY, velocityY, canceled });
};

beforeEach(() => {
  gesture.attach.mockClear();
  gesture.spring.mockClear();
  gesture.timing.mockClear();
  gesture.finish = undefined;
});

test("a static surface springs upward and installs no gesture", () => {
  const sheet = BottomSheet({ mode: "static", className: "floating", children: "controls" });
  if (typeof sheet.type !== "function") throw new Error("Expected a static sheet");
  const surface: unknown = sheet.type(sheet.props);
  if (!isValidElement(surface)) throw new Error("Expected the animated surface");
  expect(surface.type).toBe("AnimatedView");
  expect(surface.props).toMatchObject({ className: "floating", children: "controls" });
  expect(gesture.attach).not.toHaveBeenCalled();
  expect(gesture.spring).toHaveBeenLastCalledWith(0, {
    damping: 36,
    stiffness: 260,
    overshootClamping: true,
  });
});

test("dismissal can attach to the whole surface or only a separate handle", () => {
  const full = renderDismiss(vi.fn());
  expect(full.type).toBe("GestureDetector");
  const handleOnly = renderDismiss(vi.fn(), true);
  expect(handleOnly.type).toBe("AnimatedView");
  expect(handleOnly.props.children).toEqual([
    expect.objectContaining({
      type: "GestureDetector",
      props: expect.objectContaining({ children: "handle" }),
    }),
    "body",
  ]);
  renderDismiss(vi.fn(), true, false);
  expect(gesture.attach).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
});

test("Credits and Route Steps spring upward on open", () => {
  const spring = { damping: 36, stiffness: 260, overshootClamping: true };
  renderDismiss(vi.fn(), false, true, true);
  expect(gesture.spring).toHaveBeenLastCalledWith(0, spring);
  gesture.spring.mockClear();
  renderDismiss(vi.fn(), true, true, false);
  expect(gesture.spring).toHaveBeenLastCalledWith(0, spring);
});

test("place cards spring upward from an empty height on open", () => {
  const spring = { damping: 36, stiffness: 260, overshootClamping: true };
  const height = makeMutable(0);
  renderDraggable({
    mode: "snap",
    sheet: "collapsed",
    heights: { collapsed: 160, default: 360, expanded: 700 },
    height,
    onChange: vi.fn(),
    onClose: vi.fn(),
    children: "place",
  });
  expect(gesture.spring).toHaveBeenLastCalledWith(160, spring);
  expect(height.value).toBe(160);
});

test("a closing request slides Credits down before onClose", () => {
  const onClose = vi.fn();
  renderDraggable({
    mode: "dismiss",
    visible: true,
    closing: true,
    dismissLikeCollapsed: true,
    onClose,
    children: "body",
  });
  expect(gesture.timing).toHaveBeenLastCalledWith(800, { duration: 180 }, expect.any(Function));
  expect(onClose).not.toHaveBeenCalled();
  gesture.finish?.(true);
  expect(onClose).toHaveBeenCalledOnce();
});

test("a closing request collapses place cards before onClose", () => {
  const onClose = vi.fn();
  const height = makeMutable(160);
  renderDraggable({
    mode: "snap",
    sheet: "collapsed",
    heights: { collapsed: 160, default: 360, expanded: 700 },
    height,
    closing: true,
    onChange: vi.fn(),
    onClose,
    children: "place",
  });
  expect(gesture.timing).toHaveBeenLastCalledWith(0, { duration: 180 }, expect.any(Function));
  expect(onClose).not.toHaveBeenCalled();
  gesture.finish?.(true);
  expect(onClose).toHaveBeenCalledOnce();
});

test("a closing request slides static nav cards down before onClose", () => {
  const onClose = vi.fn();
  const sheet = BottomSheet({
    mode: "static",
    closing: true,
    onClose,
    children: "nav",
  });
  if (typeof sheet.type !== "function") throw new Error("Expected a static sheet");
  sheet.type(sheet.props);
  expect(gesture.timing).toHaveBeenLastCalledWith(800, { duration: 180 }, expect.any(Function));
  expect(onClose).not.toHaveBeenCalled();
  gesture.finish?.(true);
  expect(onClose).toHaveBeenCalledOnce();
});

test("dismissal notifies the caller only after a completed animation", () => {
  const onClose = vi.fn();
  renderDismiss(onClose);
  dragDown();
  expect(onClose).not.toHaveBeenCalled();
  expect(gesture.finish).toBeTypeOf("function");
  gesture.finish?.(false);
  expect(onClose).not.toHaveBeenCalled();
  dragDown();
  gesture.finish?.(true);
  expect(onClose).toHaveBeenCalledOnce();
});

test("Credits uses the collapsed rule without changing Route Steps", () => {
  const closeCredits = vi.fn();
  renderDismiss(closeCredits, false, true, true);
  dragDown(40, 650);
  dragDown(41, 651, true);
  expect(gesture.finish).toBeUndefined();
  dragDown(20, 651);
  expect(gesture.finish).toBeTypeOf("function");
  gesture.finish?.(true);
  expect(closeCredits).toHaveBeenCalledOnce();
});

test.each([
  [120, 320],
  [340, 340],
])("Credits exits to its measured height without reversing a drag of %i", (drag, target) => {
  const closeCredits = vi.fn();
  const detector = renderDismiss(closeCredits, false, true, true);
  const surface = detector.props.children;
  if (
    !isValidElement<{ onLayout: (event: { nativeEvent: { layout: { height: number } } }) => void }>(
      surface,
    )
  ) {
    throw new Error("Expected the animated surface");
  }
  surface.props.onLayout({ nativeEvent: { layout: { height: 320 } } });
  dragDown(drag);
  expect(gesture.timing).toHaveBeenLastCalledWith(target, { duration: 180 }, expect.any(Function));
  expect(closeCredits).not.toHaveBeenCalled();
  gesture.finish?.(true);
  expect(closeCredits).toHaveBeenCalledOnce();
});

test("Route Steps keeps its original handle-only dismissal threshold", () => {
  const closeSteps = vi.fn();
  renderDismiss(closeSteps, true);
  expect(gesture.attach).toHaveBeenLastCalledWith(
    expect.objectContaining({ activeOffsetY: [-8, 8] }),
  );
  dragDown(41, 651);
  expect(gesture.finish).toBeUndefined();
  expect(gesture.spring).toHaveBeenLastCalledWith(0, { damping: 18, stiffness: 180 });
  dragDown(101);
  expect(gesture.timing).toHaveBeenLastCalledWith(800, { duration: 180 }, expect.any(Function));
  expect(gesture.finish).toBeTypeOf("function");
  gesture.finish?.(true);
  expect(closeSteps).toHaveBeenCalledOnce();
});

test("Credits and place cards use the same activation and spring for a short drag", () => {
  const closeCredits = vi.fn();
  renderDismiss(closeCredits, false, true, true);
  expect(gesture.attach).toHaveBeenLastCalledWith(
    expect.objectContaining({ activeOffsetY: [-6, 6] }),
  );
  dragDown(20, 100);
  const spring = { damping: 36, stiffness: 260, overshootClamping: true };
  expect(gesture.spring).toHaveBeenLastCalledWith(0, { ...spring, velocity: 100 });
  expect(gesture.finish).toBeUndefined();

  const onChange = vi.fn();
  renderDraggable({
    mode: "snap",
    sheet: "collapsed",
    heights: { collapsed: 160, default: 360, expanded: 700 },
    height: makeMutable(160),
    onChange,
    onClose: vi.fn(),
    children: "place",
  });
  expect(gesture.attach).toHaveBeenLastCalledWith(
    expect.objectContaining({ activeOffsetY: [-6, 6] }),
  );
  dragDown(20, 100);
  expect(gesture.spring).toHaveBeenLastCalledWith(160, { ...spring, velocity: -100 });
  expect(onChange).toHaveBeenLastCalledWith("collapsed");
  dragDown(-200);
  expect(onChange).toHaveBeenLastCalledWith("default");
});
