type PhotoPaths = Record<string, string>;
export type PhotoManifest = {
  version: 1;
  buildings: PhotoPaths;
  rooms: Record<string, PhotoPaths>;
};

export const mediaOrigin = "https://media.cmumaps.com";
const photoPath = /^\/photos\/[a-f0-9]{64}\.jpg$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPhotoPaths = (value: unknown): value is PhotoPaths =>
  isRecord(value) &&
  Object.entries(value).every(
    ([key, path]) => key.length > 0 && typeof path === "string" && photoPath.test(path),
  );

const isRoomPaths = (value: unknown): value is Record<string, PhotoPaths> =>
  isRecord(value) &&
  Object.entries(value).every(
    ([key, paths]) => key.length > 0 && isPhotoPaths(paths) && Object.keys(paths).length > 0,
  );

export function parsePhotoManifest(value: unknown): PhotoManifest {
  if (!isRecord(value)) throw new Error("Invalid photo manifest");
  const { version, buildings, rooms } = value;
  if (
    version !== 1 ||
    !isPhotoPaths(buildings) ||
    !isRoomPaths(rooms) ||
    Object.keys(buildings).length + Object.keys(rooms).length === 0
  ) {
    throw new Error("Invalid photo manifest");
  }
  return { version, buildings, rooms };
}

const own = <T>(record: Record<string, T> | undefined, key: string): T | undefined =>
  record && Object.hasOwn(record, key) ? record[key] : undefined;

export function photoCandidates(
  manifest?: PhotoManifest,
  buildingCode?: string,
  roomName?: string,
  origin = mediaOrigin,
): string[] {
  if (!manifest || !buildingCode) return [];
  const room = roomName ? own(own(manifest.rooms, buildingCode), roomName) : undefined;
  const building = own(manifest.buildings, buildingCode);
  return [...new Set([room, building].filter(Boolean))].map((path) => `${origin}${path}`);
}

type ManifestIO = {
  read: () => Promise<unknown>;
  fetch: () => Promise<unknown>;
  write: (manifest: PhotoManifest) => Promise<void> | void;
};

export function createManifestLoader(io: ManifestIO) {
  let loading: Promise<void> | undefined;
  let current: PhotoManifest | undefined;
  const listeners = new Set<() => void>();
  const publish = (manifest: PhotoManifest) => {
    current = manifest;
    for (const listener of listeners) listener();
  };
  return {
    snapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      return (loading ??= (async () => {
        try {
          publish(parsePhotoManifest(await io.read()));
        } catch {
          // A fresh install or an unreadable cache can still use the network.
        }
        try {
          const manifest = parsePhotoManifest(await io.fetch());
          publish(manifest);
          await io.write(manifest);
        } catch {
          // Keep the last valid copy when offline or when the response is invalid.
        }
      })());
    },
  };
}
