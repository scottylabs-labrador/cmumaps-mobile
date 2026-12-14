import { useEffect } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import { env } from "@/env";
import { useMapStore } from "@/store";

const watchOptions: Location.LocationOptions = {
  accuracy: Location.Accuracy.Balanced,
  distanceInterval: 8,
};

let subscription: Location.LocationSubscription | null = null;
let inFlight: Promise<boolean> | null = null;
let watchGeneration = 0;

const stopWatch = () => {
  watchGeneration += 1;
  subscription?.remove();
  subscription = null;
};

const startWatch = async () => {
  const generation = watchGeneration;
  const setUserPosition = useMapStore.getState().setUserPosition;
  const position = await Location.getCurrentPositionAsync({});
  if (generation !== watchGeneration) {
    return;
  }
  setUserPosition({
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
  });
  const next = await Location.watchPositionAsync(watchOptions, (update) => {
    if (generation !== watchGeneration) {
      return;
    }
    setUserPosition({
      latitude: update.coords.latitude,
      longitude: update.coords.longitude,
    });
  });
  if (generation !== watchGeneration) {
    next.remove();
    return;
  }
  subscription?.remove();
  subscription = next;
};

/** Test helper: drop the module-level watch and in-flight promise. */
export const resetUserLocationForTests = () => {
  stopWatch();
  inFlight = null;
};

/**
 * Ensure location permission + watch, single-flight across mount / AppState / Directions.
 * `request: true` may show the system dialog when not already granted.
 * `request: false` only reads current permission (resume path).
 */
export const syncUserLocation = async (options: { request: boolean }): Promise<boolean> => {
  const spoofedLocation = env.spoofedLocation;
  if (spoofedLocation) {
    useMapStore.getState().setUserPosition(spoofedLocation);
    return true;
  }

  if (inFlight) {
    return inFlight;
  }

  inFlight = (async () => {
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        if (!options.request) {
          stopWatch();
          useMapStore.getState().setUserPosition(null);
          return false;
        }
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        stopWatch();
        useMapStore.getState().setUserPosition(null);
        return false;
      }
      if (!subscription) {
        await startWatch();
      }
      return subscription !== null;
    } catch {
      stopWatch();
      useMapStore.getState().setUserPosition(null);
      return false;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
};

export const useUserLocation = () => {
  useEffect(() => {
    const spoofedLocation = env.spoofedLocation;
    if (spoofedLocation) {
      useMapStore.getState().setUserPosition(spoofedLocation);
      return;
    }

    void syncUserLocation({ request: true });
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void syncUserLocation({ request: false });
      }
    });

    return () => {
      listener.remove();
      stopWatch();
    };
  }, []);
};

export const requestUserLocation = async () => syncUserLocation({ request: true });
