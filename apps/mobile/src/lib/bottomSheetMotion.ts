import type { SheetState } from "@/store";

export const sheetStates = ["collapsed", "default", "expanded"] as const;

export const snapHeights = (
  measured: Pick<Record<SheetState, number>, "collapsed" | "default">,
  available: number,
) => {
  const expanded = Math.max(1, available);
  const gap = Math.min(1, expanded / 3);
  return {
    collapsed: Math.min(measured.collapsed, expanded - 2 * gap),
    default: Math.min(Math.max(measured.default, measured.collapsed + 48), expanded - gap),
    expanded,
  };
};

export const shouldDismissPlaceSheet = (
  distanceBelowCollapsed: number,
  velocityY: number,
  startedCollapsed: boolean,
  canceled: boolean,
) => {
  "worklet";
  return (
    !canceled &&
    (distanceBelowCollapsed > 40 ||
      (startedCollapsed && velocityY > 650 && distanceBelowCollapsed > -48))
  );
};

export const resolveSheetRelease = (
  sheet: SheetState,
  heights: Record<SheetState, number>,
  released: number,
  velocityY: number,
  canceled: boolean,
  points: readonly SheetState[] = sheetStates,
): SheetState | "dismiss" => {
  "worklet";
  if (canceled) return sheet;
  if (
    shouldDismissPlaceSheet(
      heights.collapsed - released,
      velocityY,
      sheet === "collapsed",
      canceled,
    )
  ) {
    return "dismiss";
  }

  const projected = released - Math.max(-2500, Math.min(2500, velocityY)) * 0.18;
  const snaps = points.length > 0 ? points : sheetStates;
  let nearest = snaps[0]!;
  for (const point of snaps) {
    if (Math.abs(heights[point] - projected) < Math.abs(heights[nearest] - projected)) {
      nearest = point;
    }
  }
  return nearest;
};

export const shouldDismissFixedSheet = (dy: number, velocityY: number, canceled: boolean) => {
  "worklet";
  return !canceled && (dy > 100 || velocityY > 1100);
};
