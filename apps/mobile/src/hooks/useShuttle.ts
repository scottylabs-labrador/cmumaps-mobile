import * as SecureStore from "expo-secure-store";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { useShuttleLive, useShuttleNetwork, type ShuttleNetwork } from "@/api/client";
import { readShuttleStack, shuttleStackKey } from "@/lib/shuttleSession";

export function useShuttleForeground(active: boolean) {
  const [state, setState] = useState(AppState.currentState);
  useEffect(() => {
    setState(AppState.currentState);
    const subscription = AppState.addEventListener("change", setState);
    return () => subscription.remove();
  }, []);
  return active && state === "active";
}

export function useShuttleData(account: string | null, active: boolean) {
  const foreground = useShuttleForeground(active);
  const network = useShuttleNetwork(account, foreground);
  const live = useShuttleLive(account, foreground);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!foreground) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [foreground]);
  return { foreground, network, live, now };
}

type StoredStack = { key: string; ids: string[] | null };
const pendingWrites = new Map<string, Promise<void>>();

export function useShuttleStack(account: string | null, network: ShuttleNetwork | undefined) {
  const key = account ? shuttleStackKey(account) : null;
  const [loaded, setLoaded] = useState<StoredStack | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<StoredStack | null>(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    setError(false);
    void (pendingWrites.get(key) ?? Promise.resolve())
      .then(() => SecureStore.getItemAsync(key))
      .then((value) => {
        if (cancelled) return;
        const next = { key, ids: readShuttleStack(value) };
        latest.current = next;
        setLoaded(next);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, key]);

  const defaultIds = useMemo(
    () => network?.routes.filter((route) => !route.nightSafe).map((route) => route.id),
    [network],
  );
  const ready = key !== null && loaded?.key === key && defaultIds !== undefined;
  const ids = ready ? (loaded.ids ?? defaultIds) : null;
  const save = (key: string, ids: string[]) => {
    const next = { key, ids };
    latest.current = next;
    setLoaded(next);
    setError(false);
    const write = (pendingWrites.get(key) ?? Promise.resolve())
      .then(() => SecureStore.setItemAsync(key, JSON.stringify(next.ids)))
      .catch(() => {
        if (latest.current === next) setError(true);
      })
      .finally(() => {
        if (pendingWrites.get(key) === write) pendingWrites.delete(key);
      });
    pendingWrites.set(key, write);
  };
  useEffect(() => {
    if (!ready || !key || latest.current?.key !== key || latest.current.ids !== null) return;
    save(key, defaultIds);
  }, [defaultIds, key, ready]);
  const update = (routeId: string, add: boolean) => {
    if (!ready || !key || latest.current?.key !== key) return;
    const current = latest.current.ids ?? defaultIds;
    save(key, add ? [...new Set([...current, routeId])] : current.filter((id) => id !== routeId));
  };
  return {
    ids,
    error,
    retry: () => {
      const saved = latest.current;
      if (ready && key && saved?.key === key && saved.ids) save(key, saved.ids);
      else setAttempt((value) => value + 1);
    },
    add: (routeId: string) => update(routeId, true),
    remove: (routeId: string) => update(routeId, false),
  };
}
