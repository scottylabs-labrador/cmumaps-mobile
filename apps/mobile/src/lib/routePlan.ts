import type {
  Buildings,
  GeoCoordinate,
  GeoRooms,
  PreciseRoute,
  PrinterDetails,
} from "@cmumaps/common";
import type { CampusDataAdapter } from "../api/adapter";
import { formatFloorCode, parseWaypointToken } from "./campusTarget";
import {
  DEFAULT_DISTANCE_UNIT,
  type DistanceUnitPreference,
  formatDistance,
  type FormattedDistance,
  roundFeet,
} from "./distance";

export type RouteKind = "Fastest" | "Inside";

export const ROUTE_KINDS: readonly RouteKind[] = ["Fastest", "Inside"];

export interface Waypoint {
  query?: string;
  label: string;
  buildingCode?: string;
  error?: string;
}

export interface RouteSummary extends FormattedDistance {
  feet: number;
  minutes: number;
  arrival: string;
}

export interface RoutePlan {
  status: "idle" | "loading" | "unavailable" | "ready";
  selectedKind: RouteKind;
  availableKinds: RouteKind[];
  activeRoute: PreciseRoute | undefined;
  summary: RouteSummary | null;
  line: GeoCoordinate[];
  error?: string;
  canGo: boolean;
}

export const summarizeDistance = (
  meters: number,
  now = Date.now(),
  unit: DistanceUnitPreference = DEFAULT_DISTANCE_UNIT,
): RouteSummary => {
  // Keep the existing ETA calculation independent of the display units.
  const roundedMeters = Math.max(0, Math.round(meters));
  const minutes = roundedMeters <= 0 ? 0 : Math.max(1, Math.round(roundedMeters / 250));
  const arrival = new Date(now + minutes * 60 * 1000).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return { feet: roundFeet(meters), ...formatDistance(meters, unit, "summary"), minutes, arrival };
};

export const summarizeRoute = (
  route: PreciseRoute | undefined,
  now = Date.now(),
  unit: DistanceUnitPreference = DEFAULT_DISTANCE_UNIT,
): RouteSummary | null => {
  if (!route) {
    return null;
  }
  return summarizeDistance(route.path.distance, now, unit);
};

export const resolveWaypointData = (
  token: string,
  buildings: Buildings | undefined,
  rooms: GeoRooms | undefined,
  userPosition: GeoCoordinate | null,
  printer?: PrinterDetails | null,
): Waypoint => {
  const parsed = parseWaypointToken(token, buildings);

  switch (parsed.kind) {
    case "empty":
      return { label: "" };
    case "user":
      if (!userPosition) {
        return { label: "Your Location (unavailable)" };
      }
      return {
        query: `coordinate:${userPosition.latitude},${userPosition.longitude}`,
        label: "Your Location",
      };
    case "coordinate":
      return { query: `coordinate:${parsed.token}`, label: "Pinned place" };
    case "printer":
      if (printer?.id === parsed.id) {
        return {
          query: printer.waypoint,
          label: printer.waypointLabel,
          buildingCode: printer.buildingCode,
        };
      }
      return { label: "Printer", error: printer === undefined ? undefined : "Printer unavailable" };
    case "building":
      return {
        query: `building:${parsed.buildingCode}`,
        label: buildings?.[parsed.buildingCode]?.name ?? parsed.buildingCode,
        buildingCode: parsed.buildingCode,
      };
    case "floor":
      return {
        query: `floor:${formatFloorCode(parsed)}`,
        label: `${buildings?.[parsed.buildingCode]?.name ?? parsed.buildingCode} floor ${parsed.floor}`,
        buildingCode: parsed.buildingCode,
      };
    case "room": {
      const building = buildings?.[parsed.buildingCode];
      const room = rooms?.[parsed.roomName];
      if (!room) {
        return {
          label: `${parsed.buildingCode} ${parsed.roomName}`,
          buildingCode: parsed.buildingCode,
          error: rooms ? "Unknown room" : undefined,
        };
      }
      return {
        query: `room:${room.id}`,
        label: room.alias || `${building?.name ?? parsed.buildingCode} ${parsed.roomName}`,
        buildingCode: parsed.buildingCode,
      };
    }
    case "invalid":
      return {
        label: parsed.label,
        buildingCode: parsed.buildingCode,
        error: parsed.error,
      };
  }
};

export const buildRoutePlan = (input: {
  srcToken: string;
  dstToken: string;
  start: Waypoint;
  end: Waypoint;
  userPosition: GeoCoordinate | null;
  selectedKind: RouteKind;
  routes: Record<string, PreciseRoute> | undefined;
  isLoading: boolean;
  isError: boolean;
  now?: number;
  unit?: DistanceUnitPreference;
}): RoutePlan => {
  const {
    srcToken,
    dstToken,
    start,
    end,
    userPosition,
    selectedKind,
    routes,
    isLoading,
    isError,
    now,
    unit,
  } = input;

  if (!srcToken && !dstToken) {
    return {
      status: "idle",
      selectedKind,
      availableKinds: [],
      activeRoute: undefined,
      summary: null,
      line: [],
      canGo: false,
    };
  }

  const originReady = srcToken !== "user" || Boolean(userPosition);
  if (!originReady) {
    return {
      status: "unavailable",
      selectedKind,
      availableKinds: [],
      activeRoute: undefined,
      summary: null,
      line: [],
      error: "Path unavailable",
      canGo: false,
    };
  }

  const endpointError = start.error ?? end.error;
  if (endpointError) {
    return {
      status: "unavailable",
      selectedKind,
      availableKinds: [],
      activeRoute: undefined,
      summary: null,
      line: [],
      error: endpointError,
      canGo: false,
    };
  }

  if (isError) {
    return {
      status: "unavailable",
      selectedKind,
      availableKinds: [],
      activeRoute: undefined,
      summary: null,
      line: [],
      error: "Path unavailable",
      canGo: false,
    };
  }

  const availableKinds = ROUTE_KINDS.filter((kind) => Boolean(routes?.[kind]));
  const effectiveKind: RouteKind = routes?.[selectedKind]
    ? selectedKind
    : routes?.Fastest
      ? "Fastest"
      : routes?.Inside
        ? "Inside"
        : selectedKind;
  const activeRoute = routes?.[effectiveKind];

  if (!activeRoute) {
    return {
      status: isLoading || !start.query || !end.query ? "loading" : "unavailable",
      selectedKind: effectiveKind,
      availableKinds,
      activeRoute: undefined,
      summary: null,
      line: [],
      error: isLoading || !start.query || !end.query ? undefined : "Path unavailable",
      canGo: false,
    };
  }

  return {
    status: "ready",
    selectedKind: effectiveKind,
    availableKinds,
    activeRoute,
    summary: summarizeRoute(activeRoute, now, unit),
    line: activeRoute.path.path.map((node) => node.coordinate),
    canGo: true,
  };
};

const fetchWaypoint = async (
  adapter: RouteDataAdapter,
  token: string,
  buildings: Buildings,
  userPosition: GeoCoordinate | null,
): Promise<Waypoint> => {
  const parsed = parseWaypointToken(token, buildings);
  const rooms =
    parsed.kind === "room" && parsed.buildingCode !== "outside"
      ? await adapter.getFloorplan(formatFloorCode(parsed))
      : undefined;
  let printer: PrinterDetails | null | undefined;
  if (parsed.kind === "printer") {
    try {
      printer = (await adapter.getPrinter?.(parsed.id)) ?? null;
    } catch {
      printer = null;
    }
  }
  return resolveWaypointData(token, buildings, rooms, userPosition, printer);
};

type RouteDataAdapter = CampusDataAdapter & {
  getPrinter?: (id: string) => Promise<PrinterDetails | null>;
};

export const planRouteWithAdapter = async (
  adapter: RouteDataAdapter,
  options: {
    srcToken: string;
    dstToken: string;
    userPosition: GeoCoordinate | null;
    selectedKind: RouteKind;
    now?: number;
  },
): Promise<{ start: Waypoint; end: Waypoint; plan: RoutePlan }> => {
  const buildings = await adapter.getBuildings();
  const [start, end] = await Promise.all([
    fetchWaypoint(adapter, options.srcToken, buildings, options.userPosition),
    fetchWaypoint(adapter, options.dstToken, buildings, options.userPosition),
  ]);

  let routes: Record<string, PreciseRoute> | undefined;
  let isError = false;
  if (start.query && end.query) {
    try {
      routes = await adapter.getRoutes(start.query, end.query);
    } catch {
      isError = true;
    }
  }

  const plan = buildRoutePlan({
    srcToken: options.srcToken,
    dstToken: options.dstToken,
    start,
    end,
    userPosition: options.userPosition,
    selectedKind: options.selectedKind,
    routes,
    isLoading: false,
    isError,
    now: options.now,
  });

  return { start, end, plan };
};
