import { File, Paths } from "expo-file-system";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createManifestLoader, mediaOrigin, photoCandidates } from "./photoManifest";

const cache = new File(Paths.document, "campus-photo-manifest-v1.json");
const loader = createManifestLoader({
  read: async () => JSON.parse(await cache.text()),
  fetch: async () => {
    const response = await fetch(`${mediaOrigin}/manifest.json`);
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
  const photo = photoCandidates(manifest, buildingCode, roomName).find((uri) => !failures.has(uri));
  return {
    photo,
    onPhotoError: () => {
      if (photo) setFailures((previous) => new Set(previous).add(photo));
    },
  };
}
