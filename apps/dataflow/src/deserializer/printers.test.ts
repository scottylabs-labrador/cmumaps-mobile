import { expect, test, vi } from "vite-plus/test";
import { printersSchema } from "../scrapers/printers/printerSnapshot.ts";
import { buildPrinterRows } from "./printers.ts";
import { loadPrinterSnapshot } from "./s3.ts";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

const listing = {
  sourceBuilding: "Baker Hall",
  destination: "Floor 1, 140 Corridor",
  buildingCode: "BH",
  floorLevel: "1",
  roomName: "140",
  blackAndWhite: true,
  color: false,
  letter: true,
  tabloid: false,
  duplex: true,
  copyAndScan: false,
  supportText: "[Computing Services](mailto:it-help@cmu.edu)",
};
const snapshot = printersSchema.parse([listing]);
const map = {
  buildings: [{ buildingCode: "BH" }],
  floors: [{ buildingCode: "BH", floorLevel: "1" }],
  rooms: [
    { buildingCode: "BH", floorLevel: "2", name: "140", roomId: "other-floor" },
    { buildingCode: "BH", floorLevel: "1", name: "140", roomId: "corridor" },
  ],
};

test("imports the display label and room ID from the exact building and floor", () => {
  expect(buildPrinterRows(snapshot, map)).toEqual([
    {
      displayText: "Baker Hall, Floor 1, 140 Corridor",
      buildingCode: "BH",
      floorLevel: "1",
      roomId: "corridor",
      blackAndWhite: true,
      color: false,
      letter: true,
      tabloid: false,
      duplex: true,
      copyAndScan: false,
      supportText: listing.supportText,
    },
  ]);
});

test("falls back to a floor or building when the current map lacks a specific target", () => {
  expect(buildPrinterRows(snapshot, { ...map, rooms: [] })[0]).toMatchObject({
    buildingCode: "BH",
    floorLevel: "1",
    roomId: null,
  });
  expect(buildPrinterRows(snapshot, { ...map, floors: [] })[0]).toMatchObject({
    buildingCode: "BH",
    floorLevel: null,
    roomId: null,
  });
});

test("rejects unknown buildings, ambiguous rooms, and duplicate display labels", () => {
  expect(() => buildPrinterRows(snapshot, { ...map, buildings: [] })).toThrow(
    "unknown building BH",
  );
  expect(() =>
    buildPrinterRows(snapshot, {
      ...map,
      rooms: [
        ...map.rooms,
        { buildingCode: "BH", floorLevel: "1", name: "140", roomId: "duplicate" },
      ],
    }),
  ).toThrow("Ambiguous room");
  const collision = printersSchema.parse([
    listing,
    { ...listing, sourceBuilding: "Baker Hall, Floor 1", destination: "140 Corridor" },
  ]);
  expect(() => buildPrinterRows(collision, map)).toThrow("Duplicate printer label");
});

test("treats only NoSuchKey as absent and rejects malformed or empty snapshots", async () => {
  const fail = (code: string) => () => Promise.reject(Object.assign(new Error(code), { code }));
  await expect(loadPrinterSnapshot(fail("NoSuchKey"))).resolves.toBeNull();
  await expect(loadPrinterSnapshot(fail("AccessDenied"))).rejects.toThrow("AccessDenied");
  await expect(loadPrinterSnapshot(async () => "{")).rejects.toThrow();
  await expect(loadPrinterSnapshot(async () => "[]")).rejects.toThrow();
  await expect(loadPrinterSnapshot(async () => JSON.stringify(snapshot))).resolves.toEqual(
    snapshot,
  );
});
