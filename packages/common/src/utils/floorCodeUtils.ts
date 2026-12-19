/**
 * Extract the building code associated with the floor code.
 *
 * @param floorCode (e.g: GHC-4)
 * @returns The building code associated with the floor code (e.g: GHC)
 */
export const extractBuildingCode = (floorCode: string) => floorCode.split("-")[0];

/**
 * Extract the floor level associated with the floor code.
 *
 * @param floorCode (e.g: GHC-4)
 * @returns The floor level associated with the floor code (e.g: 4)
 */
export const extractFloorLevel = (floorCode: string) => floorCode.split("-")[1];

/** Explicit low-to-high order for campus floor labels. */
export const FLOOR_LEVEL_ORDER: readonly string[] = [
  "EV",
  "G4",
  "G3",
  "G2",
  "G1",
  "LL",
  "F",
  "E",
  "D",
  "C",
  "CM",
  "B",
  "BM",
  "A",
  "AM",
  "L",
  "G",
  "1",
  "1M",
  "M",
  "2",
  "2M",
  "3",
  "3M",
  "4",
  "4M",
  "B.5",
  "5",
  "5R",
  "6",
  "7",
  "8",
  "8M",
  "9",
  "11",
  "12",
  "14",
  "R",
  "PH",
];
