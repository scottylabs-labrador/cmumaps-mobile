import { expect, test, vi } from "vite-plus/test";
import { printersSchema } from "../schemas/printers.ts";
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
    { buildingCode: "OTHER", floorLevel: "1", name: "140" },
    { buildingCode: "BH", floorLevel: "1", name: "140" },
  ],
};

test("imports the display label and room name from the exact building and floor", () => {
  expect(buildPrinterRows(snapshot, map)).toEqual([
    {
      displayText: "Baker Hall 140 Printer",
      buildingCode: "BH",
      floorLevel: "1",
      roomName: "140",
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
    rooms: [{ buildingCode: "WEH", floorLevel: "4", name: "4400" }],
  };
  expect(buildPrinterRows(overridden, overrideMap).map(({ displayText }) => displayText)).toEqual([
    "Intersection Lounge Printer",
    "Wean Hall Sorrells Library Printer",
    "Scaife Hall Floor 2 Common Area Printer",
    "Cyert Hall Floor 1 (Atrium) Printer",
  ]);
});

test("falls back to a mapped floor when the current map lacks the room", () => {
  const otherFloor = { buildingCode: "BH", floorLevel: "2", name: "140" };
  expect(buildPrinterRows(snapshot, { ...map, rooms: [otherFloor] })[0]).toMatchObject({
    buildingCode: "BH",
    floorLevel: "1",
    roomName: null,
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
  expect(buildPrinterRows(floorAndRoom, map).map(({ roomName }) => roomName)).toEqual([
    "140",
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
      rooms: [...map.rooms, { buildingCode: "BH", floorLevel: "1", name: "140" }],
    }),
  ).toThrow("Ambiguous room");
  const collision = printersSchema.parse([
    listing,
    { ...listing, sourceBuilding: "Baker Hall, Floor 1", destination: "140 Corridor" },
  ]);
  expect(() => buildPrinterRows(collision, map)).toThrow("Duplicate printer label");
});

test("reports missing printers.json and preserves other S3 errors", async () => {
  const missing = Object.assign(new Error("Object not found"), { code: "NoSuchKey" });
  await expect(loadPrinterSnapshot(() => Promise.reject(missing))).rejects.toMatchObject({
    message: "Missing required S3 object: printers.json",
    cause: missing,
  });

  const denied = Object.assign(new Error("Access denied"), { code: "AccessDenied" });
  await expect(loadPrinterSnapshot(() => Promise.reject(denied))).rejects.toBe(denied);
});

test("requires a valid, nonempty S3 printer snapshot", async () => {
  await expect(loadPrinterSnapshot(async () => JSON.parse("{"))).rejects.toThrow(SyntaxError);
  await expect(loadPrinterSnapshot(async () => [])).rejects.toMatchObject({
    issues: [expect.objectContaining({ code: "too_small", minimum: 1 })],
  });
  await expect(loadPrinterSnapshot(async () => snapshot)).resolves.toEqual(snapshot);
});
