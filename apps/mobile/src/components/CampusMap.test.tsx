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
  useCallback: (callback: unknown) => callback,
  useEffect: vi.fn(),
  useMemo: (compute: () => unknown) => compute(),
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
vi.mock("react-native-svg", () => ({
  default: "Svg",
  Circle: "Circle",
  Path: "Path",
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
import { ShuttleMapLayers, type ShuttleMapOverlay } from "./shuttle/ShuttleMapLayers";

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

test("Shuttle layers coexist with walking directions and don't dismiss the selection on map press", () => {
  const shuttle: ShuttleMapOverlay = {
    network: {
      version: "1",
      timezone: "America/New_York",
      routes: [],
      stops: [],
      shapes: [],
      trips: [],
      calendar: [],
      exceptions: [],
    },
    routeIds: ["route"],
    vehicles: [],
    now: 1000,
    onStop: vi.fn(),
    onVehicle: vi.fn(),
    onRoute: vi.fn(),
  };
  const onPressMap = vi.fn();
  const line = [position, { ...position, latitude: position.latitude + 0.001 }];
  const tree = CampusMap({ ...props, shuttle, onPressMap, line });
  const children = tree.props.children.flat(Infinity);
  const layers = children.find(
    (child: { type?: unknown } | null) => child?.type === ShuttleMapLayers,
  );
  const walking = children.find((child: { type?: unknown } | null) => child?.type === "Polyline");
  expect(layers?.props.overlay).toBe(shuttle);
  expect(walking?.props.coordinates).toEqual(line);
  expect(walking?.props.zIndex).toBe(5);
  layers?.props.onFeaturePress();
  tree.props.onPress({ nativeEvent: { action: "press" } });
  expect(onPressMap).not.toHaveBeenCalled();

  const empty = CampusMap({ ...props, shuttle: { ...shuttle, routeIds: [] } });
  expect(
    empty.props.children
      .flat(Infinity)
      .some((child: { type?: unknown } | null) => child?.type === ShuttleMapLayers),
  ).toBe(false);

  const shuttleMode = CampusMap({
    ...props,
    shuttle,
    shuttleActive: true,
    line,
    completedLine: line,
    remainingLine: line,
  });
  expect(
    shuttleMode.props.children
      .flat(Infinity)
      .some((child: { type?: unknown } | null) => child?.type === "Polyline"),
  ).toBe(false);
});

test("Shuttle mode hides building outlines even before shuttle data loads", () => {
  const buildings = {
    CUC: {
      code: "CUC",
      name: "Cohon University Center",
      floors: ["1"],
      defaultFloor: "1",
      defaultOrdinal: 1,
      labelLatitude: position.latitude,
      labelLongitude: position.longitude,
      shape: [[position, { ...position, latitude: 40.445 }, { ...position, longitude: -79.945 }]],
      hitbox: [],
      isMapped: true,
    },
  };
  const outlines = (shuttleActive: boolean) =>
    CampusMap({ ...props, buildings, shuttleActive })
      .props.children.flat(Infinity)
      .filter(
        (child: { type?: unknown; key?: string } | null) =>
          child?.type === "Polygon" && child.key === "CUC",
      );
  expect(outlines(false)).toHaveLength(1);
  expect(outlines(true)).toHaveLength(0);
});

test("Shuttle layers filter to selected routes, reveal stops by zoom, and keep last-known vehicles tappable", () => {
  const now = Date.parse("2026-01-23T12:00:00Z");
  const shape = { id: "shape", points: [position, { ...position, latitude: 40.445 }] };
  const stop = { id: "stop", name: "Morewood", description: null, position };
  const trip = {
    id: "trip",
    routeId: "red",
    shapeId: shape.id,
    serviceId: "never",
    visits: [
      {
        stopId: stop.id,
        arrivalSeconds: 0,
        departureSeconds: 0,
        sequence: 1,
        pickupType: 0,
        dropOffType: 0,
      },
    ],
    frequencies: [],
  };
  const baseVehicle = {
    id: "bus",
    routeId: "red",
    tripId: trip.id,
    serviceDate: null,
    startTime: null,
    scheduleRelationship: "SCHEDULED",
    label: "1",
    position,
    bearing: 75,
    speedMetersPerSecond: null,
    stopId: null,
    currentStatus: "IN_TRANSIT_TO",
    occupancyStatus: null,
    updatedAt: now,
    lastKnown: true,
  };
  const overlay: ShuttleMapOverlay = {
    network: {
      version: "1",
      timezone: "America/New_York",
      routes: [
        { id: "red", color: "#FF0000", name: "Red", longName: "Red", nightSafe: false },
        { id: "blue", color: "#0000FF", name: "Blue", longName: "Blue", nightSafe: false },
      ],
      stops: [stop],
      shapes: [shape],
      trips: [trip, { ...trip, id: "blue-trip", routeId: "blue" }],
      calendar: [],
      exceptions: [],
    },
    routeIds: ["red"],
    vehicles: [baseVehicle, { ...baseVehicle, id: "blue-bus", routeId: "blue", lastKnown: false }],
    now,
    onStop: vi.fn(),
    onVehicle: vi.fn(),
    onRoute: vi.fn(),
  };
  const layerProps = { overlay, mapHeight: 800, heading: 30, onFeaturePress: vi.fn() };
  const layers = ShuttleMapLayers({ ...layerProps, latitudeDelta: 0.003 });
  const [lines, stops, vehicles] = layers.props.children;
  expect(lines).toHaveLength(1);
  const [outline, line] = lines[0].props.children;
  expect(outline.props.strokeWidth).toBeGreaterThan(line.props.strokeWidth);
  expect(line.props.strokeColor).toBe("#FF0000");
  expect(line.props.lineCap).toBe("round");
  expect(line.props.lineDashPattern).toEqual([1, 10]);
  expect(outline.props.lineDashPattern).toEqual(line.props.lineDashPattern);
  line.props.onPress({ stopPropagation: vi.fn() });
  expect(overlay.onRoute).toHaveBeenCalledWith("red");
  expect(stops).toHaveLength(1);
  stops[0].props.onPress();
  expect(overlay.onStop).toHaveBeenCalledWith("stop");
  expect(vehicles).toHaveLength(1);
  expect(vehicles[0].props.accessibilityLabel).toContain("last known location");
  expect(vehicles[0].props.children.props.style.transform).toEqual([{ rotate: "45deg" }]);
  vehicles[0].props.onPress();
  expect(overlay.onVehicle).toHaveBeenCalledWith("bus");

  const overview = ShuttleMapLayers({
    ...layerProps,
    overlay: { ...overlay, vehicles: [{ ...baseVehicle, lastKnown: false }] },
    latitudeDelta: 0.1,
  });
  expect(overview.props.children[1]).toBeNull();
  const [runningOutline, runningLine] = overview.props.children[0][0].props.children;
  expect(runningLine.props.strokeColor).toBe(line.props.strokeColor);
  expect(runningLine.props.lineDashPattern).toBeUndefined();
  expect(runningOutline.props.lineDashPattern).toBeUndefined();
});
