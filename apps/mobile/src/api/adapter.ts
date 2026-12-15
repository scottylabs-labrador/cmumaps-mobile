import type { Buildings, GeoRooms, PreciseRoute, PrinterDetails } from "@cmumaps/common";

export interface SearchDocument {
  id: string;
  nameWithSpace: string;
  fullNameWithSpace: string;
  labelPosition: { latitude: number; longitude: number } | null;
  type: "room" | "building" | "floor" | "printer";
  printer?: PrinterDetails;
  roomType?: string;
  floor?: { buildingCode: string; level: string };
  alias: string;
}

export interface CampusDataAdapter {
  getBuildings: () => Promise<Buildings>;
  search: (query: string) => Promise<SearchDocument[]>;
  getFloorplan: (floorCode: string) => Promise<GeoRooms>;
  getRoutes: (start: string, end: string) => Promise<Record<string, PreciseRoute>>;
}
