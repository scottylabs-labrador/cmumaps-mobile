import type { ReactElement } from "react";
import type { PrinterCapability } from "@cmumaps/common";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import type { SearchDocument } from "@/api/adapter";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  nearby: vi.fn(),
  fetchNextPage: vi.fn(),
}));
vi.mock("@/api/client", () => ({ useSearch: mocks.search, useNearbyRooms: mocks.nearby }));
vi.mock("use-debounce", () => ({
  useDebounce: <T,>(value: T) => [value],
}));
vi.mock("@/hooks/useSearchPosition", () => ({ useSearchPosition: () => null }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ setQueryData: vi.fn() }) }));
vi.mock("@/lib/campusTarget", () => ({
  nearbyRoomWaypointToken: vi.fn(),
  targetFromSearchDocument: vi.fn(),
  targetWaypointToken: vi.fn(),
}));
vi.mock("@/theme", () => ({ theme: {} }));
vi.mock("lucide-react-native", () => ({
  Building: "Building",
  Printer: "Printer",
  DoorClosed: "DoorClosed",
  Layers: "Layers",
  LocateFixed: "LocateFixed",
}));
vi.mock("react-native", () => ({
  FlatList: "FlatList",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  Text: "Text",
  View: "View",
}));

import { SearchResults } from "./SearchResults";

const document: SearchDocument = {
  id: "A",
  type: "building",
  nameWithSpace: "A",
  fullNameWithSpace: "Building A",
  labelPosition: null,
  alias: "",
};
const otherDocument = { ...document, id: "B" };
const pick = vi.fn();
const toggleCapability = vi.fn();
type Element = ReactElement<{
  children: (ReactElement<{ onPress: () => void }> | null)[];
}>;
type List = ReactElement<{
  data?: SearchDocument[];
  keyboardDismissMode: string;
  keyboardShouldPersistTaps: string;
  onEndReached: () => void;
  ListFooterComponent?: Element;
  ListHeaderComponent?: Element;
}>;

const render = (
  query = "building",
  showYourLocation = false,
  printerFilters: PrinterCapability[] | null = null,
) =>
  SearchResults({
    query,
    printerFilters,
    onToggleCapability: toggleCapability,
    showYourLocation,
    nearbyPosition: { latitude: 40, longitude: -79 },
    pickingWaypoint: showYourLocation,
    onPickWaypoint: pick,
    onSelectTarget: vi.fn(),
  })?.props.children as List;

const results = {
  data: { pages: [{ items: [document] }] },
  hasNextPage: true,
  fetchNextPage: mocks.fetchNextPage,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.search.mockReturnValue(results);
  mocks.nearby.mockReturnValue({ isSuccess: true, data: [otherDocument] });
});

test("dragging the results dismisses the keyboard without swallowing result taps", () => {
  const { keyboardDismissMode, keyboardShouldPersistTaps } = render().props;
  expect(keyboardDismissMode).toBe("on-drag");
  expect(keyboardShouldPersistTaps).toBe("handled");
});

test("loads at the end, appends the next page, and stops when exhausted", () => {
  render().props.onEndReached();
  expect(mocks.fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
  mocks.search.mockReturnValue({ ...results, isFetching: true, isFetchingNextPage: true });
  render().props.onEndReached();
  expect(mocks.fetchNextPage).toHaveBeenCalledTimes(1);
  mocks.search.mockReturnValue({
    ...results,
    data: { pages: [...results.data.pages, { items: [otherDocument] }] },
    hasNextPage: false,
  });
  const list = render();
  expect(list.props.data).toEqual([document, otherDocument]);
  list.props.onEndReached();
  expect(mocks.fetchNextPage).toHaveBeenCalledTimes(1);
});

test("keeps previous results and retries a failed page only when asked", () => {
  mocks.search.mockReturnValue({ ...results, isError: true, isFetchNextPageError: true });
  const list = render();
  list.props.onEndReached();
  expect(mocks.fetchNextPage).not.toHaveBeenCalled();
  expect(list.props.data).toEqual([document]);
  list.props.ListFooterComponent?.props.children
    .find((child) => child?.props.onPress)
    ?.props.onPress();
  expect(mocks.fetchNextPage).toHaveBeenCalledTimes(1);
});

test("a different query remounts the list at the top and uses its own results", () => {
  const first = render(" building ");
  mocks.search.mockReturnValue({ isLoading: true });
  const next = render("room");
  expect(mocks.search.mock.calls).toEqual([
    ["building", null, null],
    ["room", null, null],
  ]);
  expect(first.key).not.toBe(next.key);
  expect(next.props.data).toBeUndefined();
});

test("Searching and empty states stay compact while results expand", () => {
  const withResults = SearchResults({
    query: "building",
    printerFilters: null,
    onToggleCapability: toggleCapability,
    showYourLocation: false,
    nearbyPosition: null,
    pickingWaypoint: false,
    onPickWaypoint: pick,
    onSelectTarget: vi.fn(),
  });
  expect(withResults?.props.className).toContain("flex-1");

  mocks.search.mockReturnValue({ isLoading: true });
  const searching = SearchResults({
    query: "gates",
    printerFilters: null,
    onToggleCapability: toggleCapability,
    showYourLocation: false,
    nearbyPosition: null,
    pickingWaypoint: false,
    onPickWaypoint: pick,
    onSelectTarget: vi.fn(),
  });
  expect(searching?.props.className).not.toContain("flex-1");

  mocks.search.mockReturnValue({ isSuccess: true, data: { pages: [{ items: [] }] } });
  const empty = SearchResults({
    query: "gates north annex",
    printerFilters: null,
    onToggleCapability: toggleCapability,
    showYourLocation: false,
    nearbyPosition: null,
    pickingWaypoint: false,
    onPickWaypoint: pick,
    onSelectTarget: vi.fn(),
  });
  expect(empty?.props.className).not.toContain("flex-1");
});

test("blank waypoint search keeps nearby results and Your Location without paging", () => {
  const list = render(" ", true);
  expect(list.props.data).toEqual([otherDocument]);
  list.props.ListHeaderComponent?.props.children[1]?.props.onPress();
  expect(pick).toHaveBeenCalledWith("user");
  list.props.onEndReached();
  expect(mocks.fetchNextPage).not.toHaveBeenCalled();
});

test("blank map search does not render a results card", () => {
  expect(render("")).toBeUndefined();
});

test("Printer browsing exposes capability filter chips", () => {
  const initial = render("printer", false, []);
  const filtered = render("printer", false, ["color"]);
  expect(initial.key).not.toBe(filtered.key);
  expect(mocks.search).toHaveBeenLastCalledWith("printer", null, ["color"]);
  const filterList = filtered.props.ListHeaderComponent?.props
    .children[0] as unknown as ReactElement<{
    children: ReactElement<{ accessibilityState: { selected: boolean }; onPress: () => void }>[];
  }>;
  expect(filterList.props.children).toHaveLength(6);
  const selected = filterList.props.children.find(
    (child) => child.props.accessibilityState.selected,
  );
  selected?.props.onPress();
  expect(toggleCapability).toHaveBeenCalledWith("color");
});
