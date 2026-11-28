import { expect, test } from "vite-plus/test";
import { placeSheetKey } from "./placeSheet";

test("building and floor selections share size, but rooms and other places reset it", () => {
  const building = placeSheetKey({ kind: "building", buildingCode: "GHC" });
  expect(placeSheetKey({ kind: "floor", buildingCode: "GHC", floor: "5" })).toBe(building);
  expect(placeSheetKey({ kind: "floor", buildingCode: "GHC", floor: "6" })).toBe(building);
  expect(placeSheetKey({ kind: "building", buildingCode: "CIC" })).not.toBe(building);
  expect(
    placeSheetKey({ kind: "room", buildingCode: "GHC", floor: "5", roomName: "5210" }),
  ).not.toBe(building);
  expect(
    placeSheetKey({ kind: "room", buildingCode: "GHC", floor: "5", roomName: "5210" }),
  ).not.toBe(placeSheetKey({ kind: "room", buildingCode: "GHC", floor: "5", roomName: "5201" }));
});
