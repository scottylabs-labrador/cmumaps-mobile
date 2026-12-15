import { expect, test } from "vite-plus/test";
import {
  resolveSheetRelease,
  shouldDismissFixedSheet,
  shouldDismissPlaceSheet,
  snapHeights,
} from "./bottomSheetMotion";

const heights = { collapsed: 160, default: 360, expanded: 700 };

test("snap heights follow content measurements and keep their order in tight layouts", () => {
  expect(snapHeights(heights, 700)).toEqual(heights);
  expect(snapHeights({ collapsed: 160, default: 170 }, 700).default).toBe(208);
  expect(snapHeights(heights, 180)).toEqual({ collapsed: 160, default: 179, expanded: 180 });
  const constrained = snapHeights(heights, 0);
  expect(constrained.collapsed).toBeGreaterThan(0);
  expect(constrained.default).toBeGreaterThan(constrained.collapsed);
  expect(constrained.expanded).toBeGreaterThan(constrained.default);
});

test("place sheets snap to the closest size after projecting release velocity", () => {
  expect(resolveSheetRelease("default", heights, 270, 0, false)).toBe("default");
  expect(resolveSheetRelease("default", heights, 270, 300, false)).toBe("collapsed");
  expect(resolveSheetRelease("default", heights, 420, -700, false)).toBe("expanded");
});

test("printer sheets only snap between collapsed and default", () => {
  const printerSnaps = ["collapsed", "default"] as const;
  expect(resolveSheetRelease("default", heights, 420, -700, false, printerSnaps)).toBe("default");
  expect(resolveSheetRelease("collapsed", heights, 500, -900, false, printerSnaps)).toBe("default");
  expect(resolveSheetRelease("default", heights, 200, 400, false, printerSnaps)).toBe("collapsed");
});

test("place sheets dismiss below the collapsed threshold or on a fast collapsed swipe", () => {
  expect(resolveSheetRelease("default", heights, 119, 0, false)).toBe("dismiss");
  expect(resolveSheetRelease("default", heights, 120, 0, false)).toBe("collapsed");
  expect(resolveSheetRelease("collapsed", heights, 180, 651, false)).toBe("dismiss");
  expect(resolveSheetRelease("default", heights, 180, 651, false)).toBe("collapsed");
});

test("a canceled place drag returns to the original snap point even past dismissal", () => {
  expect(resolveSheetRelease("expanded", heights, 0, 2000, true)).toBe("expanded");
});

test.each([
  [40, 650, false, false],
  [41, 0, false, true],
  [20, 651, false, true],
  [-47, 651, false, true],
  [-48, 651, false, false],
  [50, 900, true, false],
] as const)(
  "Credits and collapsed place cards agree for offset %i, velocity %i, canceled %s",
  (offset, velocityY, canceled, closes) => {
    expect(shouldDismissPlaceSheet(offset, velocityY, true, canceled)).toBe(closes);
    expect(
      resolveSheetRelease("collapsed", heights, heights.collapsed - offset, velocityY, canceled) ===
        "dismiss",
    ).toBe(closes);
  },
);

test("fixed sheets dismiss only for sufficient downward distance or speed", () => {
  expect(shouldDismissFixedSheet(100, 1100, false)).toBe(false);
  expect(shouldDismissFixedSheet(101, 0, false)).toBe(true);
  expect(shouldDismissFixedSheet(20, 1101, false)).toBe(true);
  expect(shouldDismissFixedSheet(-120, -1300, false)).toBe(false);
  expect(shouldDismissFixedSheet(150, 1200, true)).toBe(false);
});
