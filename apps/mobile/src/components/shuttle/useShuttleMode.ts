import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Keyboard, useWindowDimensions } from "react-native";
import type MapView from "react-native-maps";
import type { Camera, Region } from "react-native-maps";
import { useShuttleUpcoming } from "@/api/client";
import { useShuttleData, useShuttleStack } from "@/hooks/useShuttle";
import { cameraForRegion } from "@/lib/geometry";
import {
  shuttleBack,
  shuttleBounds,
  visibleShuttleRoutes,
  type ShuttleView,
} from "@/lib/shuttleSession";

type MarkerDetail = { kind: "stop" | "vehicle"; id: string };
const emptyIds: readonly string[] = [];

export function useShuttleMode(account: string | null, viewRegion: Region | null) {
  const size = useWindowDimensions();
  const mapRef = useRef<MapView>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const active = owner !== null && owner === account;
  const [view, setView] = useState<ShuttleView>({ kind: "map" });
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState<MarkerDetail | null>(null);
  const snapshot = useRef<Promise<Partial<Camera> | undefined> | null>(null);
  const beforePreview = useRef<Promise<Partial<Camera> | undefined> | null>(null);
  const hasFramed = useRef(false);
  const command = useRef(0);
  const { foreground, network, live, now } = useShuttleData(active ? account : null, active);
  const stack = useShuttleStack(active ? account : null, network.data);
  const routes = network.data?.routes ?? [];
  const added = useMemo(
    () =>
      (stack.ids ?? emptyIds).flatMap((id) => {
        const route = network.data?.routes.find((item) => item.id === id);
        return route ? [route] : [];
      }),
    [network.data, stack.ids],
  );
  const routeIds = useMemo(
    () =>
      active
        ? visibleShuttleRoutes(
            view,
            added.map(({ id }) => id),
          )
        : emptyIds,
    [active, added, view],
  );
  const vehicles =
    live.data?.networkVersion === network.data?.version ? (live.data?.vehicles ?? []) : [];
  const upcoming = useShuttleUpcoming(
    active ? account : null,
    detail?.kind === "stop" ? detail.id : null,
    routeIds,
    foreground,
  );

  const fallbackCamera = () => (viewRegion ? cameraForRegion(viewRegion, size) : undefined);
  const capture = () =>
    mapRef.current?.getCamera().catch(fallbackCamera) ?? Promise.resolve(fallbackCamera());
  const restore = useCallback((camera: typeof snapshot.current) => {
    const token = ++command.current;
    void camera?.then((value) => {
      if (value && token === command.current)
        mapRef.current?.animateCamera(value, { duration: 350 });
    });
  }, []);

  const frame = (ids: readonly string[], preview: boolean) => {
    if (!network.data) return;
    const region = shuttleBounds(network.data, ids, size.width / size.height, preview);
    if (!region) return;
    const token = ++command.current;
    void (preview ? beforePreview.current : snapshot.current)?.then(() => {
      if (token === command.current) {
        mapRef.current?.animateCamera(cameraForRegion(region, size), { duration: 350 });
      }
    });
  };

  useEffect(() => {
    if (!active || hasFramed.current || !stack.ids || !network.data) return;
    hasFramed.current = true;
    if (view.kind !== "route") frame(stack.ids, false);
  });

  useEffect(() => {
    if (owner !== null && owner !== account) {
      restore(snapshot.current);
      setOwner(null);
    }
  }, [account, owner, restore]);

  const back = useCallback(() => {
    Keyboard.dismiss();
    if (detail !== null) {
      setDetail(null);
      return;
    }
    const next = shuttleBack(view);
    if (view.kind === "route") restore(beforePreview.current);
    if (next) setView(next);
    else {
      restore(snapshot.current);
      setOwner(null);
    }
  }, [detail, restore, view]);

  useEffect(() => {
    if (!active) return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => listener.remove();
  }, [active, back]);

  const open = () => {
    if (!account) return;
    ++command.current;
    snapshot.current = capture();
    hasFramed.current = false;
    setView({ kind: "map" });
    setDetail(null);
    setQuery("");
    setExpanded(false);
    setOwner(account);
  };

  const select = (id: string) => {
    if (!routes.some((route) => route.id === id) || view.kind === "route") return;
    Keyboard.dismiss();
    setDetail(null);
    beforePreview.current = capture();
    setView({ kind: "route", id });
    frame([id], true);
  };

  const overlay =
    active && network.data
      ? {
          network: network.data,
          routeIds,
          vehicles,
          now,
          onStop: (id: string) => {
            Keyboard.dismiss();
            setDetail({ kind: "stop", id });
          },
          onVehicle: (id: string) => {
            Keyboard.dismiss();
            setDetail({ kind: "vehicle", id });
          },
          onRoute: select,
        }
      : undefined;

  const selectedRoute = view.kind === "route" ? routes.find(({ id }) => id === view.id) : undefined;
  const selectedStop =
    detail?.kind === "stop" ? network.data?.stops.find(({ id }) => id === detail.id) : undefined;
  const selectedVehicle =
    detail?.kind === "vehicle"
      ? vehicles.find(({ id, routeId }) => id === detail.id && routeIds.includes(routeId))
      : undefined;
  useEffect(() => {
    if (detail?.kind === "vehicle" && !selectedVehicle) setDetail(null);
    if (detail?.kind === "stop" && !selectedStop) setDetail(null);
  }, [detail, selectedStop, selectedVehicle]);

  return {
    active,
    account,
    mapRef,
    open,
    back,
    view,
    query,
    setQuery,
    routes,
    added,
    overlay,
    expanded,
    toggle: () => setExpanded((value) => !value),
    browse: () => {
      setDetail(null);
      if (view.kind === "route") restore(beforePreview.current);
      if (view.kind !== "search") setView({ kind: "search" });
    },
    select,
    stack,
    selectedRoute,
    selectedStop,
    selectedVehicle,
    upcoming,
    closeDetail: () => setDetail(null),
    detail,
    network,
    live,
    now,
    foreground,
    size,
  };
}
