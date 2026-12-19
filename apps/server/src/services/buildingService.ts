import { type Buildings, FLOOR_LEVEL_ORDER, type GeoCoordinate } from "@cmumaps/common";
import { db } from "@cmumaps/db/client";

export const buildingService = {
  async getBuildings(database: Pick<typeof db, "query"> = db): Promise<Buildings> {
    // get all buildings and their floors and default floor
    const dbBuildings = await database.query.building.findMany({
      with: { floors: true },
    });

    const buildings: Buildings = {};
    for (const dbBuilding of dbBuildings) {
      buildings[dbBuilding.buildingCode] = {
        code: dbBuilding.buildingCode,
        name: dbBuilding.name,
        defaultOrdinal: dbBuilding.defaultOrdinal,
        defaultFloor: dbBuilding.floors.find((floor) => floor.isDefault)?.floorLevel ?? null,
        labelLatitude: dbBuilding.labelLatitude,
        labelLongitude: dbBuilding.labelLongitude,
        shape: dbBuilding.shape as unknown as GeoCoordinate[][],
        hitbox: dbBuilding.hitbox as unknown as GeoCoordinate[],
        floors: this.sortFloors(dbBuilding.floors.map((floor) => floor.floorLevel)),
        // TODO: need to add isMapped field to the database
        isMapped: true,
      };
    }
    return buildings;
  },

  sortFloors(floors: string[]) {
    const rank = (floor: string) => {
      const index = FLOOR_LEVEL_ORDER.indexOf(floor);
      return index === -1 ? FLOOR_LEVEL_ORDER.length : index;
    };
    return floors.sort((a, b) => rank(a) - rank(b));
  },
};
