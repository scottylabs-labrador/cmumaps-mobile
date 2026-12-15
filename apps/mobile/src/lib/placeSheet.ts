import type { PrinterSupportPart } from "@cmumaps/common";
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

export type PrinterSupportContact = { label: string; href: string };

export type PrinterSupport =
  | { kind: "actions"; contacts: [PrinterSupportContact, ...PrinterSupportContact[]] }
  | { kind: "text"; label: string };

/**
 * Map scraper-normalized support parts into place-card actions.
 * Email/Call labels and tel extraction are owned by the printer scraper.
 */
export const printerSupport = (parts: readonly PrinterSupportPart[]): PrinterSupport | null => {
  if (parts.length === 0) return null;

  const contacts = parts
    .filter((part) => part.type === "link")
    .map((part) => ({ label: part.label, href: part.href }));
  if (contacts.length > 0) {
    return {
      kind: "actions",
      contacts: contacts as [PrinterSupportContact, ...PrinterSupportContact[]],
    };
  }

  const label = parts
    .map((part) => (part.type === "text" ? part.value : part.label))
    .join("")
    .replace(/^[\s,]+/u, "")
    .trim();
  return label ? { kind: "text", label } : null;
};
