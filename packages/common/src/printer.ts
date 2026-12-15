import type { GeoCoordinate } from "./types/index.ts";

export const printerCapabilityLabels = {
  blackAndWhite: "Black and White",
  color: "Color",
  tabloid: "Tabloid",
  copyAndScan: "Copy and Scan",
  duplex: "Double-Sided",
} as const;

export type PrinterCapability = keyof typeof printerCapabilityLabels;
export const printerCapabilities = Object.keys(printerCapabilityLabels) as PrinterCapability[];

export type PrinterSupportPart =
  | { type: "text"; value: string }
  | { type: "link"; label: string; href: string };

export interface PrinterDetails {
  id: string;
  displayText: string;
  buildingCode: string;
  floorLevel: string;
  roomName: string | null;
  capabilities: Record<PrinterCapability, boolean>;
  support: PrinterSupportPart[];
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
