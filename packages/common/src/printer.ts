import type { GeoCoordinate } from "./types/index.ts";

export const printerCapabilityLabels = {
  blackAndWhite: "Black and white",
  color: "Color",
  letter: "Letter",
  tabloid: "Tabloid",
  duplex: "Duplex",
  copyAndScan: "Copy and scan",
} as const;

export type PrinterCapability = keyof typeof printerCapabilityLabels;
export const printerCapabilities = Object.keys(printerCapabilityLabels) as PrinterCapability[];

export interface PrinterDetails {
  id: string;
  displayText: string;
  buildingCode: string;
  floorLevel: string;
  roomName: string | null;
  capabilities: Record<PrinterCapability, boolean>;
  supportText: string;
  labelPosition: GeoCoordinate;
  waypoint: string;
  waypointLabel: string;
}

export function printerTargetId(
  buildingCode: string,
  floorLevel: string,
  roomName: string | null,
  buildingFloors: readonly string[],
): string {
  const floorId = `${buildingCode}-${floorLevel}`;
  if (!roomName) return floorId;
  const inferred = /^(?:LL|EV|PH|[A-F0-9M])/u.exec(roomName)?.[0];
  return inferred === floorLevel && !buildingFloors.includes(roomName) && !/[~/]/u.test(roomName)
    ? `${buildingCode}-${roomName}`
    : `${floorId}~${encodeURIComponent(roomName)}`;
}
