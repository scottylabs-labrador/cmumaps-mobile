import { describe, expect, test } from "vite-plus/test";
import type { Buildings, GeoRooms, PreciseRoute, PrinterDetails } from "@cmumaps/common";
import type { CampusDataAdapter } from "../api/adapter";
import { formatTurnDistance } from "./distance";
import {
  buildRoutePlan,
  planRouteWithAdapter,
  resolveWaypointData,
  summarizeDistance,
  summarizeRoute,
} from "./routePlan";

const buildings: Buildings = {
  CUC: {
    code: "CUC",
    name: "Cohon University Center",
    floors: ["LL", "1", "2", "3"],
    defaultFloor: "1",
    defaultOrdinal: 1,
    labelLatitude: 40.4435,
    labelLongitude: -79.9421,
    shape: [],
    hitbox: [],
    isMapped: true,
  },
  GHC: {
    code: "GHC",
    name: "Gates & Hillman Centers",
    floors: ["1", "2", "3", "4", "5"],
    defaultFloor: "4",
    defaultOrdinal: 4,
    labelLatitude: 40.4435,
    labelLongitude: -79.9445,
    shape: [],
    hitbox: [],
    isMapped: true,
  },
};

const cucFloor2: GeoRooms = {
  "222B": {
    id: "room-222b",
    alias: "Rangos 2",
    type: "Auditorium",
    labelPosition: { latitude: 40.4435, longitude: -79.9421 },
    points: [],
    floor: { buildingCode: "CUC", level: "2" },
  },
};

const sampleRoute = (distance: number): PreciseRoute => ({
  path: {
    distance,
    path: [
      {
        id: "n1",
        coordinate: { latitude: 40.443, longitude: -79.944 },
        floor: { buildingCode: "GHC", level: "4" },
        neighbors: {},
        roomId: "",
      },
      {
        id: "n2",
        coordinate: { latitude: 40.4435, longitude: -79.9421 },
        floor: { buildingCode: "CUC", level: "2" },
        neighbors: {},
        roomId: "room-222b",
      },
    ],
  },
  instructions: [{ action: "Turn left", distance, nodeId: "n2" }],
});

const createInMemoryAdapter = (
  routesByPair: Record<string, Record<string, PreciseRoute>>,
): CampusDataAdapter => ({
  getBuildings: async () => buildings,
  search: async () => [],
  getFloorplan: async (floorCode) => (floorCode === "CUC-2" ? cucFloor2 : {}),
  getRoutes: async (start, end) => {
    const hit = routesByPair[`${start}->${end}`];
    if (!hit) {
      throw new Error("No route");
    }
    return hit;
  },
});

describe("routePlan", () => {
  const printer: PrinterDetails = {
    id: "CUC-2~Rangos, West",
    displayText: "Rangos Printer",
    buildingCode: "CUC",
    floorLevel: "2",
    roomName: "Rangos, West",
    capabilities: {
      blackAndWhite: true,
      color: false,
      tabloid: false,
      duplex: false,
      copyAndScan: false,
    },
    support: [],
    labelPosition: { latitude: 40.4435, longitude: -79.9421 },
    waypoint: "room:actual-server-room-id",
    waypointLabel: "Rangos Printer",
  };
  const printerToken = `printer:${printer.id}`;

  test("uses explicit prefixes for current location, pins, and floors", () => {
    const location = { latitude: 40.443, longitude: -79.944 };
    expect(resolveWaypointData("user", buildings, undefined, location).query).toBe(
      "coordinate:40.443,-79.944",
    );
    expect(resolveWaypointData("40.443,-79.944", buildings, undefined, null).query).toBe(
      "coordinate:40.443,-79.944",
    );
    expect(resolveWaypointData("floor:CUC-2", buildings, undefined, null).query).toBe(
      "floor:CUC-2",
    );
  });

  test("routes to and from a printer using its server waypoint and label", async () => {
    const route = sampleRoute(300);
    const adapter = {
      ...createInMemoryAdapter({
        [`building:GHC->${printer.waypoint}`]: { Fastest: route },
        [`${printer.waypoint}->building:GHC`]: { Fastest: route },
      }),
      getPrinter: async (id: string) => (id === printer.id ? printer : null),
    };
    const options = { userPosition: null, selectedKind: "Fastest" } as const;
    const to = await planRouteWithAdapter(adapter, {
      ...options,
      srcToken: "GHC",
      dstToken: printerToken,
    });
    const from = await planRouteWithAdapter(adapter, {
      ...options,
      srcToken: printerToken,
      dstToken: "GHC",
    });
    const endpoint = { query: printer.waypoint, label: printer.waypointLabel, buildingCode: "CUC" };
    expect(to.end).toEqual(endpoint);
    expect(from.start).toEqual(endpoint);
    expect(to.plan.activeRoute).toBe(route);
    expect(from.plan.activeRoute).toBe(route);
  });

  test("waits for the printer and never routes an unavailable printer to a guessed parent", async () => {
    expect(resolveWaypointData(printerToken, undefined, undefined, null)).toEqual({
      label: "Printer",
    });
    const adapter = createInMemoryAdapter({});
    const { end, plan } = await planRouteWithAdapter(
      {
        ...adapter,
        getPrinter: async () => null,
        getRoutes: async () => ({ Fastest: sampleRoute(300) }),
      },
      { userPosition: null, selectedKind: "Fastest", srcToken: "GHC", dstToken: printerToken },
    );
    expect(end.query).toBeUndefined();
    expect(plan).toMatchObject({ status: "unavailable", error: "Printer unavailable" });
  });

  test("summarizes distance in feet below 1000 ft and miles at or above 1000 ft", () => {
    const short = summarizeRoute(sampleRoute(304.4952), Date.UTC(2026, 10, 26, 15, 0));
    expect(short?.distanceValue).toBe("999");
    expect(short?.distanceUnit).toBe("ft");
    expect(short?.minutes).toBe(1);

    expect(summarizeRoute(sampleRoute(304.8))?.distanceUnit).toBe("mi");
    const long = summarizeRoute(sampleRoute(804.672), Date.UTC(2026, 10, 26, 15, 0));
    expect(long?.distanceValue).toBe("0.5");
    expect(long?.distanceUnit).toBe("mi");
    expect(long?.minutes).toBe(3);

    const arrived = summarizeDistance(0, Date.UTC(2026, 10, 26, 15, 0));
    expect(arrived.feet).toBe(0);
    expect(arrived.distanceValue).toBe("0");
    expect(arrived.distanceUnit).toBe("ft");
    expect(arrived.minutes).toBe(0);
  });

  test("switches from whole meters to kilometers above 1000 m without changing ETA", () => {
    const now = Date.UTC(2026, 10, 26, 15, 0);
    expect(summarizeRoute(sampleRoute(42.6), now, "meters")).toMatchObject({
      distanceValue: "43",
      distanceUnit: "m",
    });
    expect(summarizeDistance(1000, now, "meters")).toMatchObject({
      distanceValue: "1000",
      distanceUnit: "m",
    });
    expect(summarizeDistance(1000.1, now, "meters")).toMatchObject({
      distanceValue: "1.0",
      distanceUnit: "km",
    });
    const route = sampleRoute(2640);
    const baseline = summarizeRoute(route, now)!;
    expect(summarizeRoute(route, now, "meters")).toEqual({
      ...baseline,
      distanceValue: "2.6",
      distanceUnit: "km",
    });
    expect(baseline.minutes).toBe(11);
  });

  test("formats turn distances without switching to miles or kilometers", () => {
    expect(formatTurnDistance(42, "feet")).toBe("138 ft");
    expect(formatTurnDistance(42, "meters")).toBe("42 m");
    expect(formatTurnDistance(304.8, "feet")).toBe("1000 ft");
    expect(formatTurnDistance(1100, "meters")).toBe("1100 m");
  });

  test("uses the selected units in the route preview", () => {
    const plan = buildRoutePlan({
      srcToken: "GHC",
      dstToken: "CUC",
      start: { query: "GHC", label: "Gates & Hillman Centers" },
      end: { query: "CUC", label: "Cohon University Center" },
      userPosition: null,
      selectedKind: "Fastest",
      routes: { Fastest: sampleRoute(520) },
      isLoading: false,
      isError: false,
      unit: "meters",
    });
    expect(plan.summary).toMatchObject({ distanceValue: "520", distanceUnit: "m" });
  });

  test("marks plan unavailable when user location is missing", () => {
    const plan = buildRoutePlan({
      srcToken: "user",
      dstToken: "CUC",
      start: { label: "Your Location (unavailable)" },
      end: { query: "CUC", label: "Cohon University Center", buildingCode: "CUC" },
      userPosition: null,
      selectedKind: "Fastest",
      routes: { Fastest: sampleRoute(300) },
      isLoading: false,
      isError: false,
    });

    expect(plan.status).toBe("unavailable");
    expect(plan.error).toBe("Path unavailable");
    expect(plan.canGo).toBe(false);
    expect(plan.line).toEqual([]);
  });

  test("falls back from Fastest to Inside when only Inside exists via in-memory adapter", async () => {
    const adapter = createInMemoryAdapter({
      "building:GHC->room:room-222b": { Inside: sampleRoute(520) },
    });

    const { start, end, plan } = await planRouteWithAdapter(adapter, {
      srcToken: "GHC",
      dstToken: "CUC-222B",
      userPosition: null,
      selectedKind: "Fastest",
      now: Date.UTC(2026, 10, 26, 15, 0),
    });

    expect(start.label).toBe("Gates & Hillman Centers");
    expect(end.label).toBe("Rangos 2");
    expect(plan.status).toBe("ready");
    expect(plan.selectedKind).toBe("Inside");
    expect(plan.availableKinds).toEqual(["Inside"]);
    expect(plan.canGo).toBe(true);
    expect(plan.line).toHaveLength(2);
  });

  test("loads non-CUC room endpoints and requests routes with only the resolved pair", async () => {
    const floorRequests: string[] = [];
    const routeRequests: string[][] = [];
    const adapter: CampusDataAdapter = {
      ...createInMemoryAdapter({}),
      getFloorplan: async (floorCode) => {
        floorRequests.push(floorCode);
        return {
          "4401": {
            id: "room-ghc-4401",
            alias: "GHC classroom",
            type: "Classroom",
            labelPosition: { latitude: 40.4435, longitude: -79.9445 },
            points: [],
            floor: { buildingCode: "GHC", level: "4" },
          },
        };
      },
      getRoutes: async (...endpoints) => {
        routeRequests.push(endpoints);
        return { Fastest: sampleRoute(520) };
      },
    };

    const { start, plan } = await planRouteWithAdapter(adapter, {
      srcToken: "GHC-4401",
      dstToken: "CUC",
      userPosition: null,
      selectedKind: "Fastest",
    });

    expect(floorRequests).toEqual(["GHC-4"]);
    expect(routeRequests).toEqual([["room:room-ghc-4401", "building:CUC"]]);
    expect(start.label).toBe("GHC classroom");
    expect(plan.status).toBe("ready");
    expect(plan.canGo).toBe(true);
  });

  test("surfaces unknown building error without requesting routes", async () => {
    const adapter = createInMemoryAdapter({});
    const { plan } = await planRouteWithAdapter(adapter, {
      srcToken: "INVALID",
      dstToken: "CUC",
      userPosition: null,
      selectedKind: "Fastest",
    });

    expect(plan.status).toBe("unavailable");
    expect(plan.error).toBe("Unknown building");
    expect(plan.availableKinds).toEqual([]);
  });
});
