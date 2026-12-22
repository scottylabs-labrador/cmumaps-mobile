import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createManifestLoader, mediaOrigin, photoCandidates } from "./photoManifest";

const origin = __DEV__
  ? `http://${new URL(`http://${Constants.expoConfig?.hostUri || "localhost"}`).hostname}:8082`
  : mediaOrigin;
const cache = new File(
  Paths.document,
  __DEV__ ? "campus-photo-manifest-dev-v1.json" : "campus-photo-manifest-v1.json",
);
const loader = createManifestLoader({
  read: async () => JSON.parse(await cache.text()),
  fetch: async () => {
    const response = await fetch(`${origin}/manifest.json`);
    if (!response.ok) throw new Error(`Photo manifest returned ${response.status}`);
    return response.json();
  },
  write: (manifest) => cache.write(JSON.stringify(manifest)),
});

export function useLocationImage(buildingCode?: string, roomName?: string) {
  const manifest = useSyncExternalStore(loader.subscribe, loader.snapshot, loader.snapshot);
  const [failures, setFailures] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (buildingCode) void loader.load();
  }, [buildingCode]);
  const photo = photoCandidates(manifest, buildingCode, roomName, origin).find(
    (uri) => !failures.has(uri),
  );
  return {
    photo,
    onPhotoError: () => {
      if (photo) setFailures((previous) => new Set(previous).add(photo));
    },
  };
}
