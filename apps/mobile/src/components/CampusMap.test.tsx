import { beforeEach, expect, test, vi } from "vite-plus/test";
import type { ComponentProps } from "react";
import type MapView from "react-native-maps";

const harness = vi.hoisted(() => ({
  states: [] as unknown[],
  cursor: 0,
  spoofedLocation: null as { latitude: number; longitude: number } | null,
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: vi.fn(),
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => {
    const index = harness.cursor++;
    if (!(index in harness.states)) harness.states[index] = initial;
    return [harness.states[index], (value: unknown) => (harness.states[index] = value)];
  },
}));
vi.mock("react-native", () => ({
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  Platform: { OS: "ios" },
  Text: "Text",
  View: "View",
}));
vi.mock("nativewind", () => ({ cssInterop: vi.fn() }));
vi.mock("react-native-maps", () => ({
  default: "MapView",
  Marker: "Marker",
  Polygon: "Polygon",
  Polyline: "Polyline",
}));
vi.mock("@cmumaps/common", () => ({ getRoomTypeDetails: vi.fn() }));
vi.mock("@/env", () => ({
  env: {
    get spoofedLocation() {
      return harness.spoofedLocation;
    },
  },
}));
vi.mock("@/hooks/useUserHeading", () => ({ useUserHeading: () => 0 }));
vi.mock("@/lib/geometry", () => ({ cameraForRegion: vi.fn(), isInPolygon: vi.fn() }));
vi.mock("@/lib/userHeading", async () => import("../lib/userHeading"));
vi.mock("@/theme", () => ({ theme: {} }));

import { CampusMap } from "./CampusMap";
import { headingArrow, headingArrowRadius } from "../lib/userHeading";

const position = { latitude: 40.4433, longitude: -79.9436 };
const props: ComponentProps<typeof CampusMap> = {
  buildings: undefined,
  rooms: undefined,
  line: [],
  userPosition: position,
  camera: null,
  cameraIntent: "",
  onSelectBuilding: vi.fn(),
  onSelectRoom: vi.fn(),
  onLongPress: vi.fn(),
  onRegionChangeComplete: vi.fn(),
};
const render = (userPosition = props.userPosition) => {
  harness.cursor = 0;
  return CampusMap({ ...props, userPosition });
};

beforeEach(() => {
  harness.states = [];
  harness.spoofedLocation = null;
});

test("shows the GHC test pin instead of the native blue dot and heading", () => {
  const ghc = { latitude: 40.4435, longitude: -79.9445 };
  harness.spoofedLocation = ghc;
  const tree = render(ghc);
  const children = tree.props.children.flat(Infinity);

  expect(tree.props.showsUserLocation).toBe(false);
  expect(children).toContainEqual(
    expect.objectContaining({
      props: expect.objectContaining({ title: "GHC (test location)", coordinate: ghc }),
    }),
  );
  expect(
    children.some((child: { props?: { zIndex?: number } } | null) => child?.props?.zIndex === 10),
  ).toBe(false);
});

test("arrow follows the native blue dot even before the slower position prop updates", () => {
  const tree = render();
  const next = { latitude: position.latitude + 0.00003, longitude: position.longitude };
  const onLocationChange: ComponentProps<typeof MapView>["onUserLocationChange"] =
    tree.props.onUserLocationChange;
  expect(onLocationChange).toBeTypeOf("function");
  onLocationChange!({
    nativeEvent: {
      coordinate: { ...next, altitude: 0, timestamp: 1, accuracy: 5, speed: 1, heading: -1 },
    },
  } as Parameters<NonNullable<typeof onLocationChange>>[0]);
  const arrow = render()
    .props.children.flat(Infinity)
    .find((child: { props?: { zIndex?: number } } | null) => child?.props?.zIndex === 10);
  expect(arrow.props.coordinates).toEqual(
    headingArrow(next, 0, headingArrowRadius(0.006337455593801167, 800)),
  );
});
