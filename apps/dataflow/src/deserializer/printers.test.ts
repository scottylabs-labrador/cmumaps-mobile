import { expect, test, vi } from "vite-plus/test";
import { printersSchema } from "../scrapers/printers/printerSnapshot.ts";
import { buildPrinterRows } from "./printers.ts";
import { loadPrinterSnapshot } from "./s3.ts";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

const capabilities = {
  blackAndWhite: true,
  color: false,
  letter: true,
  tabloid: false,
  duplex: true,
  copyAndScan: false,
  support: [
    { type: "link" as const, label: "Email Computing Services", href: "mailto:it-help@cmu.edu" },
  ],
};

const listing = {
  sourceBuilding: "Baker Hall",
  destination: "Floor 1, 140 Corridor",
  buildingCode: "BH",
  floorLevel: "1",
  roomName: "140",
  ...capabilities,
};
const snapshot = printersSchema.parse([listing]);
const map = {
  buildings: [{ buildingCode: "BH", name: "Baker Hall" }],
  floors: [{ buildingCode: "BH", floorLevel: "1" }],
  rooms: [
    { buildingCode: "BH", floorLevel: "2", name: "140", roomId: "other-floor" },
    { buildingCode: "BH", floorLevel: "1", name: "140", roomId: "corridor" },
  ],
};

test("imports the display label and room ID from the exact building and floor", () => {
  expect(buildPrinterRows(snapshot, map)).toEqual([
    {
      displayText: "Baker Hall 140 Printer",
      buildingCode: "BH",
      floorLevel: "1",
      roomId: "corridor",
      blackAndWhite: true,
      color: false,
      letter: true,
      tabloid: false,
      duplex: true,
      copyAndScan: false,
      support: listing.support,
    },
  ]);
});

test("uses building name and floor when the listing has no room", () => {
  const floorOnly = printersSchema.parse([{ ...listing, destination: "Floor 1", roomName: null }]);
  expect(buildPrinterRows(floorOnly, map)[0]?.displayText).toBe("Baker Hall Floor 1 Printer");
});

test("applies named display overrides", () => {
  const overridden = printersSchema.parse([
    {
      ...capabilities,
      sourceBuilding: "Margaret Morrison Plaza (MMP)",
      destination: "Intersection Lounge",
      buildingCode: "MMC",
      floorLevel: "A",
      roomName: null,
    },
    {
      ...capabilities,
      sourceBuilding: "Wean Hall",
      destination: "Sorrells Library, Floor 4",
      buildingCode: "WEH",
      floorLevel: "4",
      roomName: "4400",
    },
    {
      ...capabilities,
      sourceBuilding: "Scaife Hall",
      destination: "Floor 2 Common Area",
      buildingCode: "SH",
      floorLevel: "2",
      roomName: null,
    },
    {
      ...capabilities,
      sourceBuilding: "Cyert Hall",
      destination: "Floor 1 (Atrium)",
      buildingCode: "CYH",
      floorLevel: "1",
      roomName: null,
    },
  ]);
  const overrideMap = {
    buildings: [
      { buildingCode: "MMC", name: "Margaret Morrison Apartments C & Plaza" },
      { buildingCode: "WEH", name: "Wean Hall" },
      { buildingCode: "SH", name: "Scaife Hall" },
      { buildingCode: "CYH", name: "Cyert Hall" },
    ],
    floors: [
      { buildingCode: "MMC", floorLevel: "A" },
      { buildingCode: "WEH", floorLevel: "4" },
      { buildingCode: "SH", floorLevel: "2" },
      { buildingCode: "CYH", floorLevel: "1" },
    ],
    rooms: [{ buildingCode: "WEH", floorLevel: "4", name: "4400", roomId: "sorrells" }],
  };
  expect(buildPrinterRows(overridden, overrideMap).map(({ displayText }) => displayText)).toEqual([
    "Intersection Lounge Printer",
    "Wean Hall Sorrells Library Printer",
    "Scaife Hall Floor 2 Common Area Printer",
    "Cyert Hall Floor 1 (Atrium) Printer",
  ]);
});

test("falls back to a mapped floor when the current map lacks the room", () => {
  expect(buildPrinterRows(snapshot, { ...map, rooms: [] })[0]).toMatchObject({
    buildingCode: "BH",
    floorLevel: "1",
    roomId: null,
    displayText: "Baker Hall 140 Printer",
  });
});

test("rejects building-only targets and floors that no longer exist", () => {
  const buildingOnly = printersSchema.parse([{ ...listing, floorLevel: null, roomName: null }]);
  expect(() => buildPrinterRows(buildingOnly, map)).toThrow(
    "Baker Hall, Floor 1, 140 Corridor has no mapped floor in BH (snapshot floor: none)",
  );
  expect(() => buildPrinterRows(snapshot, { ...map, floors: [] })).toThrow(
    "has no mapped floor in BH (snapshot floor: 1)",
  );
});

test("rejects different labels resolving to the same Room or Floor, including fallback", () => {
  const sameRoom = printersSchema.parse([listing, { ...listing, destination: "Room 140" }]);
  expect(() => buildPrinterRows(sameRoom, map)).toThrow(
    "Duplicate printer label: Baker Hall 140 Printer",
  );

  const floorAndRoom = printersSchema.parse([
    listing,
    { ...listing, destination: "Floor 1", roomName: null },
  ]);
  expect(buildPrinterRows(floorAndRoom, map).map(({ roomId }) => roomId)).toEqual([
    "corridor",
    null,
  ]);
  expect(() => buildPrinterRows(floorAndRoom, { ...map, rooms: [] })).toThrow(
    "Duplicate printer map target (Floor BH 1): Baker Hall 140 Printer and Baker Hall Floor 1 Printer",
  );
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
