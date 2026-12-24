import { Fragment, useMemo } from "react";
import { Platform, View } from "react-native";
import { Marker, Polyline } from "react-native-maps";
import Svg, { Circle, Path } from "react-native-svg";
import type { components } from "../../../../server/build/swagger";
import { activeShuttleRoutes, indexShuttleMap, isLastKnownVehicle } from "./shuttleMapState";

export interface ShuttleMapOverlay {
  network: components["schemas"]["ShuttleNetwork"];
  routeIds: readonly string[];
  vehicles: readonly components["schemas"]["ShuttleVehicle"][];
  now: number;
  onStop: (id: string) => void;
  onVehicle: (id: string) => void;
  onRoute: (id: string) => void;
}

const inactiveColor = "#6B7280";
const inactiveRouteDots = [1, 10];
const fallbackColor = "#2563EB";
const routeColor = (color: string | null | undefined) =>
  color && /^#[a-f\d]{6}$/i.test(color) ? color : fallbackColor;

function outlineColor(color: string) {
  const linearChannel = (start: number) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * linearChannel(1) + 0.7152 * linearChannel(3) + 0.0722 * linearChannel(5);
  return luminance > 0.3 ? "#1F2937" : "#FFFFFF";
}

interface Props {
  overlay: ShuttleMapOverlay;
  latitudeDelta: number;
  mapHeight: number;
  heading: number;
  onFeaturePress: () => void;
}

export function ShuttleMapLayers({
  overlay,
  latitudeDelta,
  mapHeight,
  heading,
  onFeaturePress,
}: Props) {
  const { network, routeIds, vehicles, now, onStop, onVehicle, onRoute } = overlay;
  const index = useMemo(() => indexShuttleMap(network), [network]);
  const active = useMemo(
    () => activeShuttleRoutes(index, routeIds, vehicles, now),
    [index, routeIds, vehicles, now],
  );
  const visible = useMemo(() => {
    const stops = new Set<string>();
    const lines = [...new Set(routeIds)].flatMap((routeId) => {
      const route = index.trips.get(routeId);
      if (!route) return [];
      for (const stop of route.stopIds) stops.add(stop);
      const color = routeColor(index.routes.get(routeId)?.color);
      return [...route.shapeIds].flatMap((shapeId) => {
        const coordinates = index.shapes.get(shapeId);
        return coordinates && coordinates.length >= 2
          ? [{ routeId, shapeId, color, coordinates }]
          : [];
      });
    });
    return { stops: network.stops.filter(({ id }) => stops.has(id)), lines };
  }, [network, index, routeIds]);
  // Roughly 2.5 m/point at the overview cutoff and 0.9 m/point for larger stops.
  const degreesPerPoint = latitudeDelta / mapHeight;
  const stopRadius = degreesPerPoint <= 0.000008 ? 8 : 5.5;
  const lines = useMemo(
    () =>
      visible.lines
        .slice()
        .sort((a, b) => Number(active.has(a.routeId)) - Number(active.has(b.routeId))),
    [active, visible],
  );
  const isApple = Platform.OS === "ios";

  return (
    <>
      {lines.map(({ routeId, shapeId, color, coordinates }) => {
        const running = active.has(routeId);
        const lineDashPattern = running ? undefined : inactiveRouteDots;
        const zIndex = running ? 3 : 1;
        // Android spaces round dots using stroke width, so a wider casing would drift out of sync.
        return (
          <Fragment key={JSON.stringify([routeId, shapeId, running])}>
            {running || isApple ? (
              <Polyline
                coordinates={coordinates}
                strokeColor={outlineColor(color)}
                strokeWidth={8}
                lineCap="round"
                lineDashPattern={lineDashPattern}
                zIndex={zIndex}
              />
            ) : null}
            <Polyline
              coordinates={coordinates}
              strokeColor={color}
              strokeWidth={5}
              lineCap="round"
              lineDashPattern={lineDashPattern}
              zIndex={zIndex + 1}
              tappable
              onPress={(event) => {
                event.stopPropagation();
                onFeaturePress();
                onRoute(routeId);
              }}
            />
          </Fragment>
        );
      })}
      {degreesPerPoint <= 0.000022
        ? visible.stops.map((stop) => (
            <Marker
              key={`shuttle-stop-${stop.id}-${stopRadius}`}
              coordinate={stop.position}
              anchor={{ x: 0.5, y: 0.5 }}
              zIndex={6}
              accessibilityLabel={`Shuttle stop, ${stop.name}`}
              stopPropagation
              tracksViewChanges={false}
              onPress={() => {
                onFeaturePress();
                onStop(stop.id);
              }}
            >
              <Svg width={32} height={32} viewBox="0 0 32 32">
                <Circle
                  cx={16}
                  cy={16}
                  r={stopRadius}
                  fill="#FFFFFF"
                  stroke="#1F2937"
                  strokeWidth={2}
                />
                <Circle cx={16} cy={16} r={stopRadius / 3} fill="#1F2937" />
              </Svg>
            </Marker>
          ))
        : null}
      {vehicles
        .filter(({ routeId }) => routeIds.includes(routeId))
        .map((vehicle) => {
          const lastKnown = isLastKnownVehicle(vehicle, now);
          const color = lastKnown
            ? inactiveColor
            : routeColor(index.routes.get(vehicle.routeId)?.color);
          const bearing = vehicle.bearing;
          const route = index.routes.get(vehicle.routeId);
          return (
            <Marker
              key={`shuttle-vehicle-${vehicle.id}-${color}-${bearing === null}`}
              coordinate={vehicle.position}
              anchor={{ x: 0.5, y: 0.5 }}
              zIndex={7}
              flat={isApple ? undefined : true}
              rotation={isApple ? undefined : (bearing ?? 0)}
              accessibilityLabel={`${route?.name ?? "Shuttle"} vehicle${vehicle.label ? `, ${vehicle.label}` : ""}${lastKnown ? ", last known location" : ""}`}
              stopPropagation
              tracksViewChanges={false}
              onPress={() => {
                onFeaturePress();
                onVehicle(vehicle.id);
              }}
            >
              <View
                style={
                  isApple && bearing !== null
                    ? { transform: [{ rotate: `${bearing - heading}deg` }] }
                    : undefined
                }
              >
                <Svg width={36} height={36} viewBox="0 0 36 36">
                  <Circle
                    cx={18}
                    cy={18}
                    r={13}
                    fill={color}
                    stroke={outlineColor(color)}
                    strokeWidth={2}
                  />
                  {bearing !== null ? (
                    <Path d="M18 8 L25 24 L18 21 L11 24 Z" fill={outlineColor(color)} />
                  ) : (
                    <Path
                      d="M13 13 Q13 11 15 11 H21 Q23 11 23 13 V22 H21 V24 H19 V22 H17 V24 H15 V22 H13 Z M15 13 V17 H21 V13 Z"
                      fill={outlineColor(color)}
                      fillRule="evenodd"
                    />
                  )}
                </Svg>
              </View>
            </Marker>
          );
        })}
    </>
  );
}
