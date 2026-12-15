import { expect, test } from "vite-plus/test";
import { placeSheetKey, printerSupport } from "./placeSheet";

test("building and floor selections share size, but rooms and other places reset it", () => {
  const building = placeSheetKey({ kind: "building", buildingCode: "GHC" });
  expect(placeSheetKey({ kind: "floor", buildingCode: "GHC", floor: "5" })).toBe(building);
  expect(placeSheetKey({ kind: "building", buildingCode: "WEH" })).not.toBe(building);
  expect(
    placeSheetKey({ kind: "room", buildingCode: "GHC", floor: "5", roomName: "5210" }),
  ).not.toBe(building);
  expect(
    placeSheetKey({ kind: "room", buildingCode: "GHC", floor: "5", roomName: "5210" }),
  ).not.toBe(placeSheetKey({ kind: "room", buildingCode: "GHC", floor: "5", roomName: "5201" }));
});

test("printer support maps scraper links to actions and leftover copy to text", () => {
  expect(printerSupport([])).toBeNull();
  expect(
    printerSupport([
      { type: "link", label: "Email Computing Services", href: "mailto:it-help@cmu.edu" },
      { type: "link", label: "Call 412-268-4357 (HELP)", href: "tel:4122684357" },
    ]),
  ).toEqual({
    kind: "actions",
    contacts: [
      { label: "Email Computing Services", href: "mailto:it-help@cmu.edu" },
      { label: "Call 412-268-4357 (HELP)", href: "tel:4122684357" },
    ],
  });
  expect(
    printerSupport([{ type: "text", value: "Contact University Libraries Staff on Duty" }]),
  ).toEqual({
    kind: "text",
    label: "Contact University Libraries Staff on Duty",
  });
});
