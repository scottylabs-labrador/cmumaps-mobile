import type { LocalCoordinate } from "./coordTypes.ts";

export interface DoorInfo {
  /**
   * list of lines that outlines the door
   */
  lineList: number[][];

  /**
   * center of the door points
   */
  center: LocalCoordinate;

  /**
   * the id of the rooms this door connects
   */
  roomIds: string[];
}
