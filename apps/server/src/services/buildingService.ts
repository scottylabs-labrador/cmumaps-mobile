import type { Buildings, GeoCoordinate } from "@cmumaps/common";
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
    const floorCodeOrder = [
      "PH",
      "9",
      "8",
      "7",
      "6",
      "5",
      "4",
      "3",
      "2",
      "M",
      "1",
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "LL",
      "EV",
    ];
    const floorLevelSort = (f1: string, f2: string) =>
      floorCodeOrder.indexOf(f2) - floorCodeOrder.indexOf(f1);

    return floors.sort(floorLevelSort);
  },
};
