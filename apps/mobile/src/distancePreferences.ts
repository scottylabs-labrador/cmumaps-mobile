import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import { DEFAULT_DISTANCE_UNIT, type DistanceUnitPreference } from "./lib/distance";

const STORAGE_KEY = "cmumaps.distanceUnit";

interface DistancePreferences {
  unit: DistanceUnitPreference;
  setUnit: (unit: DistanceUnitPreference) => void;
}

export const useDistancePreferences = create<DistancePreferences>((set) => {
  let userSelectedUnit = false;
  let pendingWrite = Promise.resolve();

  void SecureStore.getItemAsync(STORAGE_KEY)
    .then((stored) => {
      if (!userSelectedUnit && (stored === "feet" || stored === "meters")) {
        set({ unit: stored });
      }
    })
    .catch(() => undefined);

  return {
    unit: DEFAULT_DISTANCE_UNIT,
    setUnit: (unit) => {
      userSelectedUnit = true;
      set({ unit });
      // Serialize writes so rapid changes are saved in the order they were made.
      pendingWrite = pendingWrite
        .then(() => SecureStore.setItemAsync(STORAGE_KEY, unit))
        .catch(() => undefined);
    },
  };
});
