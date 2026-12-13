export type DistanceUnitPreference = "feet" | "meters";

export interface FormattedDistance {
  distanceValue: string;
  distanceUnit: "ft" | "mi" | "m" | "km";
}

export const DEFAULT_DISTANCE_UNIT: DistanceUnitPreference = "feet";

export const roundFeet = (meters: number): number => Math.round(Math.max(0, meters) / 0.3048);

export const formatDistance = (
  meters: number,
  unit: DistanceUnitPreference,
  display: "summary" | "turn",
): FormattedDistance => {
  if (unit === "meters") {
    if (display === "summary" && meters > 1000) {
      return { distanceValue: (meters / 1000).toFixed(1), distanceUnit: "km" };
    }
    return { distanceValue: String(Math.round(Math.max(0, meters))), distanceUnit: "m" };
  }
  const feet = roundFeet(meters);
  if (display === "summary" && feet >= 1000) {
    return { distanceValue: (feet / 5280).toFixed(1), distanceUnit: "mi" };
  }
  return { distanceValue: String(feet), distanceUnit: "ft" };
};

export const formatTurnDistance = (meters: number, unit: DistanceUnitPreference): string => {
  const { distanceValue, distanceUnit } = formatDistance(meters, unit, "turn");
  return `${distanceValue} ${distanceUnit}`;
};
