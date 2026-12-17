import type { GeoCoordinate, GeoRooms, Pois, PoiType, RoomType } from "@cmumaps/common";
import { extractBuildingCode, extractFloorLevel } from "@cmumaps/common";
import { db } from "@cmumaps/db/client";
import { floor as floorTable, poi as poiTable, room as roomTable } from "@cmumaps/db/schema";
import { and, eq } from "drizzle-orm";
import { formatRoomId } from "../utils/roomId.ts";

export const floorService = {
  getFloorPois: async (floorCode: string) => {
    const buildingCode = extractBuildingCode(floorCode);
    const floorLevel = extractFloorLevel(floorCode);

    const dbPois = await db.query.poi.findMany({
      where: and(eq(poiTable.buildingCode, buildingCode), eq(poiTable.floorLevel, floorLevel)),
    });

    const pois: Pois = {};
    for (const poi of dbPois) {
      pois[poi.poiId] = {
        type: poi.type as PoiType,
        latitude: poi.latitude,
        longitude: poi.longitude,
        buildingCode: poi.buildingCode,
        floorLevel: poi.floorLevel,
      };
    }

    return pois;
  },

  getFloorplan: async (floorCode: string) => {
    const buildingCode = extractBuildingCode(floorCode);
    const floorLevel = extractFloorLevel(floorCode);

    // Get floor data for Floor type
    const floor = await db.query.floor.findFirst({
      where: and(eq(floorTable.buildingCode, buildingCode), eq(floorTable.floorLevel, floorLevel)),
    });

    if (!floor) {
      throw new Error(`Floor not found: ${floorCode}`);
    }

    // Get all rooms on the floor from the database
    const dbRooms = await db.query.room.findMany({
      where: and(eq(roomTable.buildingCode, buildingCode), eq(roomTable.floorLevel, floorLevel)),
      with: {
        aliases: true,
      },
    });

    // Convert the rooms to the format expected by the frontend
    const rooms: GeoRooms = Object.create(null) as GeoRooms;
    for (const room of dbRooms) {
      rooms[room.name] = {
        labelPosition: {
          latitude: room.labelLatitude,
          longitude: room.labelLongitude,
        },
        floor: {
          buildingCode,
          level: floorLevel,
        },
        type: room.type as RoomType,
        id: formatRoomId(buildingCode, room.name),
        alias: room.aliases.find((a) => a.isDisplayAlias)?.alias,
        points: room.polygon as unknown as GeoCoordinate[][],
      };
    }

    return rooms;
  },
};
