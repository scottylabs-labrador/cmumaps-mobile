import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  getForegroundPermissionsAsync: vi.fn(),
  requestForegroundPermissionsAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  watchPositionAsync: vi.fn(),
  spoofedLocation: null as { latitude: number; longitude: number } | null,
  userPosition: null as { latitude: number; longitude: number } | null,
  setUserPosition: vi.fn((position: { latitude: number; longitude: number } | null) => {
    mocks.userPosition = position;
  }),
}));

vi.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  PermissionStatus: {
    GRANTED: "granted",
    DENIED: "denied",
    UNDETERMINED: "undetermined",
  },
  getForegroundPermissionsAsync: mocks.getForegroundPermissionsAsync,
  requestForegroundPermissionsAsync: mocks.requestForegroundPermissionsAsync,
  getCurrentPositionAsync: mocks.getCurrentPositionAsync,
  watchPositionAsync: mocks.watchPositionAsync,
}));

vi.mock("@/env", () => ({
  env: {
    get spoofedLocation() {
      return mocks.spoofedLocation;
    },
  },
}));

vi.mock("@/store", () => ({
  useMapStore: Object.assign(
    () => ({
      setUserPosition: mocks.setUserPosition,
      userPosition: mocks.userPosition,
    }),
    {
      getState: () => ({
        setUserPosition: mocks.setUserPosition,
        userPosition: mocks.userPosition,
      }),
    },
  ),
}));

vi.mock("react-native", () => ({
  AppState: {
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

import {
  requestUserLocation,
  resetUserLocationForTests,
  syncUserLocation,
} from "./useUserLocation";

const position = {
  coords: { latitude: 40.4433, longitude: -79.9436 },
};

const grantWatch = () => {
  mocks.getCurrentPositionAsync.mockResolvedValue(position);
  mocks.watchPositionAsync.mockResolvedValue({ remove: vi.fn() });
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.spoofedLocation = null;
  mocks.userPosition = null;
  resetUserLocationForTests();
  grantWatch();
});

afterEach(() => {
  resetUserLocationForTests();
});

test("request path asks for permission when undetermined and starts the watch", async () => {
  mocks.getForegroundPermissionsAsync.mockResolvedValue({ status: "undetermined" });
  mocks.requestForegroundPermissionsAsync.mockResolvedValue({ status: "granted" });

  await expect(syncUserLocation({ request: true })).resolves.toBe(true);

  expect(mocks.requestForegroundPermissionsAsync).toHaveBeenCalledOnce();
  expect(mocks.watchPositionAsync).toHaveBeenCalledOnce();
  expect(mocks.userPosition).toEqual({
    latitude: 40.4433,
    longitude: -79.9436,
  });
});

test("request path does not start a watch when permission is denied", async () => {
  mocks.getForegroundPermissionsAsync.mockResolvedValue({ status: "denied" });
  mocks.requestForegroundPermissionsAsync.mockResolvedValue({ status: "denied" });

  await expect(syncUserLocation({ request: true })).resolves.toBe(false);

  expect(mocks.requestForegroundPermissionsAsync).toHaveBeenCalledOnce();
  expect(mocks.watchPositionAsync).not.toHaveBeenCalled();
  expect(mocks.userPosition).toBeNull();
});

test("get-only resume starts the watch when permission was granted in Settings", async () => {
  mocks.getForegroundPermissionsAsync.mockResolvedValue({ status: "granted" });

  await expect(syncUserLocation({ request: false })).resolves.toBe(true);

  expect(mocks.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(mocks.watchPositionAsync).toHaveBeenCalledOnce();
  expect(mocks.userPosition).toEqual({
    latitude: 40.4433,
    longitude: -79.9436,
  });
});

test("get-only resume clears position when permission was revoked", async () => {
  mocks.getForegroundPermissionsAsync.mockResolvedValue({ status: "granted" });
  await syncUserLocation({ request: false });
  expect(mocks.userPosition).not.toBeNull();

  mocks.getForegroundPermissionsAsync.mockResolvedValue({ status: "denied" });
  await expect(syncUserLocation({ request: false })).resolves.toBe(false);

  expect(mocks.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(mocks.userPosition).toBeNull();
});

test("single-flight shares one permission and watch setup across concurrent callers", async () => {
  let releaseGet: (value: { status: string }) => void = () => undefined;
  mocks.getForegroundPermissionsAsync.mockReturnValue(
    new Promise((resolve) => {
      releaseGet = resolve;
    }),
  );
  mocks.requestForegroundPermissionsAsync.mockResolvedValue({ status: "granted" });

  const first = syncUserLocation({ request: true });
  const second = syncUserLocation({ request: true });
  releaseGet({ status: "undetermined" });

  await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
  expect(mocks.getForegroundPermissionsAsync).toHaveBeenCalledOnce();
  expect(mocks.requestForegroundPermissionsAsync).toHaveBeenCalledOnce();
  expect(mocks.watchPositionAsync).toHaveBeenCalledOnce();
});

test("requestUserLocation uses the requesting sync path", async () => {
  mocks.getForegroundPermissionsAsync.mockResolvedValue({ status: "undetermined" });
  mocks.requestForegroundPermissionsAsync.mockResolvedValue({ status: "granted" });

  await expect(requestUserLocation()).resolves.toBe(true);
  expect(mocks.requestForegroundPermissionsAsync).toHaveBeenCalledOnce();
});
