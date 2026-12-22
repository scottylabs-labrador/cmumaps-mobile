import { expect, test, vi } from "vite-plus/test";
import {
  createManifestLoader,
  mediaOrigin,
  parsePhotoManifest,
  photoCandidates,
} from "./photoManifest";

const building = `/photos/${"a".repeat(64)}.jpg`;
const room = `/photos/${"b".repeat(64)}.jpg`;
const manifest = parsePhotoManifest({
  version: 1,
  buildings: { CUC: building },
  rooms: { CUC: { "233": room } },
});

test("orders room and building photos and skips missing or inherited keys", () => {
  expect(photoCandidates(manifest, "CUC", "233")).toEqual([
    mediaOrigin + room,
    mediaOrigin + building,
  ]);
  expect(photoCandidates(manifest, "CUC", "constructor")).toEqual([mediaOrigin + building]);
  expect(photoCandidates(manifest, "cuc", "233")).toEqual([]);
  expect(photoCandidates(undefined, "CUC")).toEqual([]);
});

test("resolves photo paths against the same local origin as the dev manifest", () => {
  const origin = "http://192.168.1.10:8082";
  expect(photoCandidates(manifest, "CUC", "233", origin)).toEqual([
    origin + room,
    origin + building,
  ]);
});

test("uses cached photos while sharing one refresh, then persists valid results", async () => {
  const response = Promise.withResolvers<unknown>();
  const cached = { ...manifest, rooms: {} };
  const fetch = vi.fn(() => response.promise);
  const write = vi.fn();
  const loader = createManifestLoader({ read: async () => cached, fetch, write });
  const notify = vi.fn();
  loader.subscribe(notify);
  const loading = loader.load();
  expect(loader.load()).toBe(loading);
  await Promise.resolve();
  expect(loader.snapshot()).toEqual(cached);
  response.resolve(manifest);
  await loading;
  expect(loader.snapshot()).toEqual(manifest);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledTimes(2);
  expect(write).toHaveBeenCalledWith(manifest);
});

test("does not overwrite the cache with malformed or external URLs", async () => {
  const write = vi.fn();
  const loader = createManifestLoader({
    read: async () => manifest,
    fetch: async () => ({ ...manifest, buildings: { CUC: "https://example.com/photo.jpg" } }),
    write,
  });
  await loader.load();
  expect(loader.snapshot()).toEqual(manifest);
  expect(write).not.toHaveBeenCalled();
});
