import type { CampusTarget } from "./campusTarget";

/** Floors belong to the building card; rooms are separate place selections. */
export const placeSheetKey = (target: CampusTarget): string => {
  switch (target.kind) {
    case "building":
    case "floor":
      return `building:${target.buildingCode}`;
    case "room":
      return `room:${target.buildingCode}:${target.roomName}`;
    case "printer":
      return `printer:${target.id}`;
    case "coordinate":
      return `coordinate:${target.latitude},${target.longitude}`;
    default:
      return target.kind;
  }
};
