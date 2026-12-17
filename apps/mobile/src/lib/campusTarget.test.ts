import { describe, expect, test } from "vite-plus/test";
import type { Buildings, GeoRooms, PrinterDetails } from "@cmumaps/common";
import {
  focusedRouteParams,
  nearbyRoomWaypointToken,
  parseCampusTarget,
  parseWaypointToken,
  printerTargetFromRouteParams,
  targetDetail,
  targetFocusedFloor,
  targetFromSearchDocument,
  targetHref,
  targetMappedRoom,
  targetPath,
  targetShareUrl,
  targetSubtitle,
  targetTitle,
  targetWaypointToken,
  withPrinterDetails,
} from "./campusTarget";
import { resolveWaypointData } from "./routePlan";

const buildings: Buildings = {
  CUC: {
    code: "CUC",
    name: "Cohon University Center",
    floors: ["LL", "1", "2", "3"],
    defaultFloor: "1",
    defaultOrdinal: 1,
    labelLatitude: 40.4435,
    labelLongitude: -79.9421,
    shape: [],
    hitbox: [],
    isMapped: true,
  },
  GHC: {
    code: "GHC",
    name: "Gates & Hillman Centers",
    floors: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    defaultFloor: "4",
    defaultOrdinal: 4,
    labelLatitude: 40.4435,
    labelLongitude: -79.9445,
    shape: [],
    hitbox: [],
    isMapped: true,
  },
};

const rooms: GeoRooms = {
  "222B": {
    id: "room-222b",
    alias: "Rangos 2",
    type: "Auditorium",
    labelPosition: { latitude: 40.4435, longitude: -79.9421 },
    points: [],
    floor: { buildingCode: "CUC", level: "2" },
  },
  "210": {
    id: "room-210",
    alias: "",
    type: "Classroom",
    labelPosition: { latitude: 40.4435, longitude: -79.9421 },
    points: [],
    floor: { buildingCode: "CUC", level: "2" },
  },
};

describe("campusTarget", () => {
  test("round-trips printer deep links and waypoints without inferring a floor from the ID", () => {
    const printer: PrinterDetails = {
      id: "CUC-2~Rangos, West",
      displayText: "Rangos Printer",
      buildingCode: "CUC",
      floorLevel: "2",
      roomName: "Rangos, West",
      capabilities: {
        blackAndWhite: true,
        color: false,
        tabloid: false,
        duplex: true,
        copyAndScan: false,
      },
      support: [{ type: "text", value: "Ask at the desk" }],
      labelPosition: { latitude: 40.4435, longitude: -79.9421 },
      waypoint: "mapped-room-id",
      waypointLabel: "Rangos Printer",
    };
    const target = targetFromSearchDocument({
      id: printer.id,
      nameWithSpace: printer.displayText,
      fullNameWithSpace: printer.displayText,
      labelPosition: printer.labelPosition,
      type: "printer",
      alias: "",
      printer,
    });
    expect(target).toEqual({ kind: "printer", id: printer.id, details: printer });
    if (!target) throw new Error("Missing Printer target");

    const path = targetPath(target);
    const token = targetWaypointToken(target);
    expect(path).toBe("/CUC-2~Rangos%2C%20West/printer");
    expect(targetFocusedFloor(target, buildings)).toEqual({ buildingCode: "CUC", floor: "2" });
    expect(targetMappedRoom(target)).toEqual({ buildingCode: "CUC", roomName: "Rangos, West" });
    expect(targetTitle(target, buildings, rooms)).toBe("Rangos Printer");
    expect(targetSubtitle(target, buildings, rooms)).toBe("Cohon University Center");
    expect(token).toBe("printer:CUC-2~Rangos, West");
    expect(parseCampusTarget(path, undefined)).toEqual({ kind: "printer", id: printer.id });
    expect(
      parseCampusTarget(decodeURIComponent(path), undefined, "", { decodedPath: true }),
    ).toEqual({ kind: "printer", id: printer.id });
    // open() reparses the path without details; title must still use displayText.
    expect(
      targetTitle(
        withPrinterDetails(parseCampusTarget(path, undefined), printer),
        buildings,
        rooms,
      ),
    ).toBe("Rangos Printer");
    expect(targetTitle(parseCampusTarget(path, undefined), buildings, rooms)).toBe("Printer");

    const shareUrl = new URL(
      targetShareUrl(target, { src: "user", dst: token }, "https://cmumaps.com"),
    );
    expect(shareUrl.pathname).toBe(path);
    expect(shareUrl.searchParams.get("src")).toBe("user");
    expect(parseWaypointToken(shareUrl.searchParams.get("dst") ?? "", undefined)).toEqual({
      kind: "printer",
      id: printer.id,
    });
  });

  test("keeps floor and conventional room printer links distinct from ordinary places", () => {
    expect(parseCampusTarget("/CUC-2/printer", undefined)).toEqual({
      kind: "printer",
      id: "CUC-2",
    });
    expect(parseCampusTarget("/CUC-222B/printer", undefined)).toEqual({
      kind: "printer",
      id: "CUC-222B",
    });
    expect(parseCampusTarget("/CUC-2%2Froom/printer", buildings)).toEqual({ kind: "unknown" });
    expect(parseCampusTarget("/CUC-2%/printer", buildings)).toEqual({ kind: "unknown" });
    expect(parseCampusTarget("/CUC-2/printer/extra", buildings)).toEqual({ kind: "unknown" });
    expect(parseWaypointToken("printer:", undefined)).toMatchObject({ kind: "invalid" });
    expect(parseWaypointToken("printer:CUC-2/room", undefined)).toMatchObject({ kind: "invalid" });
  });

  test("preserves once-decoded catch-all IDs and waypoint params from Expo navigation state", () => {
    const id = "CUC-2~Rangos%2C%20West";
    const dst = `printer:${id}`;
    const params = focusedRouteParams({
      index: 1,
      routes: [
        { params: { path: ["CUC", "printer"] } },
        { state: { routes: [{ params: { path: [id, "printer"], dst } }] } },
      ],
    });
    expect(printerTargetFromRouteParams(params?.path)).toEqual({ kind: "printer", id });
    expect(params?.dst).toBe(dst);
    expect(parseCampusTarget(`/${encodeURIComponent(id)}/printer`, undefined)).toEqual({
      kind: "printer",
      id,
    });
    expect(printerTargetFromRouteParams(["CUC-2~A/B", "printer"])).toEqual({ kind: "unknown" });
    expect(printerTargetFromRouteParams(["CUC-2"])).toBeNull();
  });

  test("resolves a nearby start using its mapped floor even when the room name has no floor prefix", () => {
    const token = nearbyRoomWaypointToken({
      id: "room-rangos",
      nameWithSpace: "CUC Rangos, West",
      fullNameWithSpace: "Cohon University Center Rangos, West",
      labelPosition: null,
      type: "room",
      floor: { buildingCode: "CUC", level: "2" },
      alias: "",
    });
    expect(parseWaypointToken(token, buildings)).toEqual({
      kind: "room",
      buildingCode: "CUC",
      floor: "2",
      roomName: "Rangos, West",
    });
    expect(
      resolveWaypointData(
        token,
        buildings,
        {
          "Rangos, West": { ...rooms["222B"]!, id: "room-rangos" },
        },
        null,
      ).query,
    ).toBe("room:room-rangos");
  });

  test("parses URL paths and floor fallback into Building, Floor, Room, and coordinates", () => {
    expect(parseCampusTarget("/", buildings)).toEqual({ kind: "home" });
    expect(parseCampusTarget("/CUC", undefined)).toEqual({ kind: "pending" });
    expect(parseCampusTarget("/CUC", buildings)).toEqual({
      kind: "building",
      buildingCode: "CUC",
    });
    expect(parseCampusTarget("/CUC-LL", buildings)).toEqual({
      kind: "floor",
      buildingCode: "CUC",
      floor: "LL",
    });
    expect(parseCampusTarget("/CUC-222B", buildings)).toEqual({
      kind: "room",
      buildingCode: "CUC",
      floor: "2",
      roomName: "222B",
    });
    expect(parseCampusTarget("/", buildings, "CUC-2")).toEqual({
      kind: "floor",
      buildingCode: "CUC",
      floor: "2",
    });
    expect(parseCampusTarget("/40.443,-79.942", buildings)).toEqual({
      kind: "coordinate",
      latitude: 40.443,
      longitude: -79.942,
    });
    expect(parseCampusTarget("/NOPE-99", buildings)).toEqual({ kind: "unknown" });
  });

  test("parses Waypoint tokens consistently across user, coordinate, building, floor, and room", () => {
    expect(parseWaypointToken("", buildings)).toEqual({ kind: "empty" });
    expect(parseWaypointToken("user", buildings)).toEqual({ kind: "user" });
    expect(parseWaypointToken("40.44,-79.94", buildings)).toEqual({
      kind: "coordinate",
      token: "40.44,-79.94",
    });
    expect(parseWaypointToken("GHC", buildings)).toEqual({
      kind: "building",
      buildingCode: "GHC",
    });
    expect(parseWaypointToken("floor:CUC-2", buildings)).toEqual({
      kind: "floor",
      buildingCode: "CUC",
      floor: "2",
    });
    expect(parseWaypointToken("CUC-222B", buildings)).toEqual({
      kind: "room",
      buildingCode: "CUC",
      floor: "2",
      roomName: "222B",
    });
    expect(parseWaypointToken("INVALID", buildings)).toEqual({
      kind: "invalid",
      label: "INVALID",
      error: "Unknown building",
    });
    expect(parseWaypointToken("floor:CUC-9", buildings)).toEqual({
      kind: "invalid",
      label: "floor:CUC-9",
      buildingCode: "CUC",
      error: "Unknown floor",
    });
  });

  test("converts SearchDocuments to CampusTargets and serializes paths, tokens, and share URLs", () => {
    const floorTarget = targetFromSearchDocument({
      id: "CUC-2",
      nameWithSpace: "CUC 2",
      fullNameWithSpace: "Cohon University Center Floor 2",
      labelPosition: null,
      type: "floor",
      floor: { buildingCode: "CUC", level: "2" },
      alias: "CUC-2",
    });
    expect(floorTarget).toEqual({ kind: "floor", buildingCode: "CUC", floor: "2" });
    expect(targetPath(floorTarget!)).toBe("/CUC-2");
    expect(targetWaypointToken(floorTarget!)).toBe("floor:CUC-2");

    const roomTarget = targetFromSearchDocument({
      id: "room-222b",
      nameWithSpace: "CUC 222B",
      fullNameWithSpace: "Cohon University Center 222B",
      labelPosition: null,
      type: "room",
      alias: "Rangos 2",
    });
    expect(roomTarget).toEqual({
      kind: "room",
      buildingCode: "CUC",
      floor: "2",
      roomName: "222B",
    });
    expect(targetFocusedFloor(roomTarget!, buildings)).toEqual({
      buildingCode: "CUC",
      floor: "2",
    });
    expect(targetTitle(roomTarget!, buildings, rooms)).toBe("Rangos 2");
    expect(targetSubtitle(roomTarget!, buildings, rooms)).toBe(
      "CUC 222B · Cohon University Center",
    );
    expect(targetDetail(roomTarget!, buildings, rooms)).toBe(
      "Auditorium in Cohon University Center",
    );
    expect(targetHref("/CUC", "GHC", "CUC-222B")).toBe("/CUC?src=GHC&dst=CUC-222B");
    expect(targetHref("/CUC", undefined, undefined)).toBe("/CUC");
    expect(
      targetShareUrl(roomTarget!, { src: "GHC", dst: "CUC-222B" }, "https://cmumaps.com"),
    ).toBe("https://cmumaps.com/CUC-222B?src=GHC&dst=CUC-222B");
  });
});
