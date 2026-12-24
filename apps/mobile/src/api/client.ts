import type {
  Buildings,
  GeoCoordinate,
  GeoRooms,
  PreciseRoute,
  PrinterCapability,
  PrinterDetails,
} from "@cmumaps/common";
import { useInfiniteQuery, useQueries, useQuery } from "@tanstack/react-query";
import type { CampusDataAdapter, SearchDocument } from "@/api/adapter";
import { authClient } from "@/auth/client";
import { notifySession } from "@/auth/sessionEvents";
import { env } from "@/env";
import type { components } from "../../../server/build/swagger";

export type { CampusDataAdapter, SearchDocument } from "@/api/adapter";

export type ShuttleNetwork = components["schemas"]["ShuttleNetwork"];
export type ShuttleRoute = ShuttleNetwork["routes"][number];
export type ShuttleStop = ShuttleNetwork["stops"][number];
export type ShuttleLive = components["schemas"]["ShuttleLive"];
export type ShuttleVehicle = ShuttleLive["vehicles"][number];
export type ShuttleWeek = components["schemas"]["ShuttleWeek"];
export type ShuttleUpcoming = components["schemas"]["ShuttleUpcoming"];

const shuttlePollMs = 15_000;

export const useShuttleNetwork = (account: string | null, active: boolean) =>
  useQuery({
    queryKey: ["shuttle", account, "network"],
    queryFn: ({ signal }) => apiGet<ShuttleNetwork>("/shuttle/network", signal),
    enabled: account !== null && active,
    staleTime: 60_000,
    refetchInterval: active ? 60_000 : false,
  });

export const useShuttleLive = (account: string | null, active: boolean) =>
  useQuery({
    queryKey: ["shuttle", account, "live"],
    queryFn: ({ signal }) => apiGet<ShuttleLive>("/shuttle/live", signal),
    enabled: account !== null && active,
    staleTime: shuttlePollMs,
    refetchInterval: active ? shuttlePollMs : false,
    retry: false,
  });

export const useShuttleWeek = (
  account: string | null,
  routeId: string | null,
  weekStart: string,
  active: boolean,
) =>
  useQuery({
    queryKey: ["shuttle", account, "week", routeId, weekStart],
    queryFn: ({ signal }) =>
      apiGet<ShuttleWeek>(
        `/shuttle/routes/${encodeURIComponent(routeId ?? "")}/week?${new URLSearchParams({ weekStart })}`,
        signal,
      ),
    enabled: account !== null && routeId !== null && active,
  });

export const useShuttleUpcoming = (
  account: string | null,
  stopId: string | null,
  routeIds: readonly string[],
  active: boolean,
) => {
  const routes = [...routeIds].sort().join(",");
  return useQuery({
    queryKey: ["shuttle", account, "upcoming", stopId, routes],
    queryFn: ({ signal }) =>
      apiGet<ShuttleUpcoming>(
        `/shuttle/stops/${encodeURIComponent(stopId ?? "")}/upcoming?${new URLSearchParams({ routeIds: routes })}`,
        signal,
      ),
    enabled: account !== null && stopId !== null && active,
    refetchInterval: active && stopId !== null ? shuttlePollMs : false,
    retry: false,
  });
};

const apiGet = async <T>(path: string, signal?: AbortSignal): Promise<T> => {
  const headers: Record<string, string> = { accept: "application/json" };
  const cookie = await authClient.getCookie();
  if (cookie) {
    headers.cookie = cookie;
  }
  const response = await fetch(`${env.serverUrl}${path}`, { headers, signal });
  if (!response.ok) {
    if (response.status === 401) notifySession("unauthorized");
    throw new Error(`${response.status} ${path}`);
  }
  return (await response.json()) as T;
};

export const httpCampusDataAdapter: CampusDataAdapter = {
  getBuildings: () => apiGet<Buildings>("/buildings"),
  getFloorplan: (floorCode) =>
    apiGet<GeoRooms>(`/floors/${encodeURIComponent(floorCode)}/floorplan`),
  getRoutes: (start, end) => {
    const params = new URLSearchParams({ start, end });
    return apiGet<Record<string, PreciseRoute>>(`/path?${params.toString()}`);
  },
};

export const useBuildings = () =>
  useQuery({
    queryKey: ["buildings"],
    queryFn: ({ signal }) => apiGet<Buildings>("/buildings", signal),
  });

interface SearchPage {
  items: SearchDocument[];
  nextOffset: number | null;
}

export const useSearch = (
  query: string,
  position: GeoCoordinate | null = null,
  printerFilters: readonly PrinterCapability[] | null = null,
) => {
  const capabilities = printerFilters?.slice().sort().join(",") ?? null;
  return useInfiniteQuery({
    queryKey: [
      "search",
      query,
      ...(position ? [position] : []),
      ...(capabilities !== null ? [{ capabilities }] : []),
    ],
    initialPageParam: 0,
    queryFn: ({ signal, pageParam }) => {
      const params = new URLSearchParams({ query, offset: String(pageParam) });
      if (position) {
        params.set("lat", String(position.latitude));
        params.set("lon", String(position.longitude));
      }
      if (capabilities !== null) {
        params.set("scope", "printer");
        if (capabilities) params.set("capabilities", capabilities);
      }
      return apiGet<SearchPage>(`/search/page?${params}`, signal);
    },
    getNextPageParam: (page) => page.nextOffset ?? undefined,
    enabled: query.length > 0,
    // A new search starts at page one, even when returning to a previous query.
    gcTime: 0,
  });
};

export const usePrinter = (id: string | null) =>
  useQuery({
    queryKey: ["printer", id],
    queryFn: ({ signal }) =>
      apiGet<PrinterDetails>(`/search/printer?${new URLSearchParams({ id: id ?? "" })}`, signal),
    enabled: id !== null,
    retry: false,
  });

export const useNearbyRooms = (position: GeoCoordinate | null) =>
  useQuery({
    queryKey: ["nearbyRooms", position],
    queryFn: ({ signal }) => {
      if (!position) return [];
      const params = new URLSearchParams({
        lat: String(position.latitude),
        lon: String(position.longitude),
      });
      return apiGet<SearchDocument[]>(`/search/nearby-rooms?${params}`, signal);
    },
    enabled: position !== null,
  });

export const useFloorplan = (floorCode: string | null, enabled = true) =>
  useQuery({
    queryKey: ["floorplan", floorCode],
    queryFn: ({ signal }) =>
      apiGet<GeoRooms>(`/floors/${encodeURIComponent(floorCode ?? "")}/floorplan`, signal),
    enabled: Boolean(floorCode) && enabled,
  });

export const useFloorplans = (floorCodes: string[], enabled: boolean) =>
  useQueries({
    queries: floorCodes.map((floorCode) => ({
      queryKey: ["floorplan", floorCode],
      queryFn: ({ signal }) =>
        apiGet<GeoRooms>(`/floors/${encodeURIComponent(floorCode)}/floorplan`, signal),
      enabled: enabled && floorCodes.length > 0,
    })),
  });

export const useRoutePaths = (start: string | undefined, end: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ["routes", start, end],
    queryFn: ({ signal }) =>
      apiGet<Record<string, PreciseRoute>>(
        `/path?${new URLSearchParams({ start: start ?? "", end: end ?? "" })}`,
        signal,
      ),
    enabled: Boolean(start && end) && enabled,
  });
