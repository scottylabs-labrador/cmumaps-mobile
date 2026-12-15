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
vi.mock("@/theme", () => ({ theme: { ink: "#111" } }));
vi.mock("lucide-react-native", () => ({
  Building: "Building",
  Copy: "Copy",
  DoorClosed: "DoorClosed",
  Expand: "Expand",
  Layers: "Layers",
  LocateFixed: "LocateFixed",
  PaintBucket: "PaintBucket",
  Printer: "Printer",
  ScanText: "ScanText",
  SquareKanban: "SquareKanban",
}));
vi.mock("react-native", () => ({
  FlatList: "FlatList",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  Text: "Text",
  View: "View",
}));

import { PrinterSearchResults, printerScopeQuery } from "./PrinterSearchResults";

const document: SearchDocument = {
  id: "p1",
  type: "printer",
  nameWithSpace: "Printer",
  fullNameWithSpace: "CUC Printer",
  labelPosition: null,
  alias: "",
};
const toggleCapability = vi.fn();

type List = ReactElement<{
  className?: string;
  data?: SearchDocument[];
  key?: string;
}>;
type Root = ReactElement<{
  className?: string;
  children: ReactElement | ReactElement[];
}>;

const root = (filters: readonly PrinterCapability[] = [], query = "printer") =>
  PrinterSearchResults({
    query,
    filters,
    onToggleCapability: toggleCapability,
    pickingWaypoint: false,
    onPickWaypoint: vi.fn(),
    onSelectTarget: vi.fn(),
  }) as Root;

const listFrom = (node: Root) => {
  const children = node.props.children;
  const child = (
    Array.isArray(children)
      ? [...children]
          .reverse()
          .find((item) => item?.type === "FlatList" || typeof item?.type === "function")
      : children
  ) as ReactElement;
  if (child.type === "FlatList") return child as List;
  return (child.type as (props: object) => List)(child.props as object);
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.search.mockReturnValue({
    data: { pages: [{ items: [document] }] },
    hasNextPage: false,
    fetchNextPage: mocks.fetchNextPage,
  });
  mocks.nearby.mockReturnValue({ isSuccess: false });
});

test("Printer filters stay outside the remounting results list", () => {
  const initialRoot = root([]);
  const filteredRoot = root(["color"]);
  const initialList = listFrom(initialRoot);
  const filteredList = listFrom(filteredRoot);
  expect(mocks.search).toHaveBeenLastCalledWith("printer", null, ["color"]);
  expect(initialList.key).toBe(filteredList.key);
  expect(filteredRoot.props.className).toContain("max-h-full");
  expect(filteredRoot.props.className).not.toContain("flex-1");

  mocks.search.mockReturnValue({ isLoading: true });
  expect(root([]).props.className).not.toContain("flex-1");

  const children = filteredRoot.props.children;
  const filtersElement = (Array.isArray(children) ? children[0] : children) as ReactElement;
  const filters = (
    typeof filtersElement.type === "function"
      ? (filtersElement.type as (props: object) => ReactElement)(filtersElement.props as object)
      : filtersElement
  ) as ReactElement<{
    children: ReactElement<{ selected: boolean; onPress: () => void }>[];
  }>;
  expect(filters.props.children).toHaveLength(5);
  const selected = filters.props.children.find((child) => child.props.selected);
  selected?.props.onPress();
  expect(toggleCapability).toHaveBeenCalledWith("color");
});

test("Printer Scope keeps the live bar query and seeds an empty bar", () => {
  expect(printerScopeQuery("")).toBe("printer");
  expect(printerScopeQuery("  ")).toBe("printer");
  expect(printerScopeQuery("color")).toBe("color");

  listFrom(root([], "color wean"));
  expect(mocks.search).toHaveBeenLastCalledWith("color wean", null, []);
  listFrom(root(["duplex"], ""));
  expect(mocks.search).toHaveBeenLastCalledWith("printer", null, ["duplex"]);
});
