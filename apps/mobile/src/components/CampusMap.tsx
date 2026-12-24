import type { Buildings, GeoCoordinate, GeoRooms } from "@cmumaps/common";
import { getRoomTypeDetails } from "@cmumaps/common";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Dimensions, Platform, Text, View } from "react-native";
import { cssInterop } from "nativewind";
import MapView, { Marker, Polygon, Polyline, type Region } from "react-native-maps";
import { env } from "@/env";
import { useUserHeading } from "@/hooks/useUserHeading";
import { cameraForRegion, isInPolygon } from "@/lib/geometry";
import type { VisibleRoomLabel } from "@/lib/mapSession";
import { headingArrow, headingArrowRadius } from "@/lib/userHeading";
import { theme } from "@/theme";
import { ShuttleMapLayers, type ShuttleMapOverlay } from "./shuttle/ShuttleMapLayers";

export type { ShuttleMapOverlay } from "./shuttle/ShuttleMapLayers";

// MapView is a native third-party component, so explicitly map className to style.
cssInterop(MapView, { className: "style" });

interface CameraTarget {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

interface Props {
  buildings: Buildings | undefined;
  rooms: GeoRooms | undefined;
  roomLabels?: VisibleRoomLabel[];
  line: GeoCoordinate[];
  completedLine?: GeoCoordinate[];
  remainingLine?: GeoCoordinate[];
  selectedRoom?: string;
  selectedBuilding?: string;
  userPosition: GeoCoordinate | null;
  camera: CameraTarget | null;
  /** Stable key for when to animate; same intent must not re-zoom. */
  cameraIntent: string;
  shuttle?: ShuttleMapOverlay;
  shuttleActive?: boolean;
  mapRef?: RefObject<MapView | null>;
  onSelectBuilding: (code: string) => void;
  onSelectRoom: (buildingCode: string, roomName: string) => void;
  onPressMap?: () => void;
  onLongPress: (coordinate: GeoCoordinate) => void;
  onRegionChangeComplete: (region: Region) => void;
}

const initialRegion = {
  latitude: 40.444,
  longitude: -79.945,
  latitudeDelta: 0.006337455593801167,
  longitudeDelta: 0.011960061265583022,
};

// Fabric's RNMapsMapView passes maxCenterCoordinateDistance straight to
// MKMapCameraZoomRange, where 0 (< min) makes the initializer return nil;
// -1 is MKMapCameraZoomDefault (unbounded max zoom-out).
const cameraZoomRange = {
  minCenterCoordinateDistance: 5,
  maxCenterCoordinateDistance: -1,
};

// Fabric never flips AIRMap.legacyZoomConstraintsEnabled off when setting
// cameraZoomRange, so regionDidChange still runs applyLegacyZoomConstrains.
// That path calls setRegion (which resets heading to north) whenever the
// rotation-inflated getZoomLevel exceeds maxZoom (default 20). Raise it past
// indoor zoom so rotate gestures stop getting yanked north.
const iosMaxZoomLevel = 28;

// GeoJSON rings repeat the first point. MapKit closes the shape itself, and the
// duplicate vertex makes the fill drop out once the map is zoomed in.
const ring = (points: GeoCoordinate[] | undefined) => {
  const coordinates = points ?? [];
  const first = coordinates[0];
  const last = coordinates.at(-1);
  if (
    coordinates.length > 1 &&
    first &&
    last &&
    first.latitude === last.latitude &&
    first.longitude === last.longitude
  ) {
    return coordinates.slice(0, -1);
  }
  return coordinates;
};

const solid = (color: string) => {
  if (!color.startsWith("#") || color.length !== 7) {
    return color;
  }
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  return `rgba(${red},${green},${blue},1)`;
};

export const CampusMap = ({
  buildings,
  rooms,
  roomLabels,
  line,
  completedLine,
  remainingLine,
  selectedRoom,
  selectedBuilding,
  userPosition,
  camera,
  cameraIntent,
  shuttle,
  onSelectBuilding,
  onSelectRoom,
  onPressMap,
  onLongPress,
  onRegionChangeComplete,
  mapRef: externalMapRef,
  shuttleActive = false,
}: Props) => {
  const internalMapRef = useRef<MapView>(null);
  const mapRef = externalMapRef ?? internalMapRef;
  const lastCameraIntent = useRef("");
  const lastFeaturePressAt = useRef(0);
  const headingRequest = useRef(0);
  const spoofedLocation = env.spoofedLocation;
  const showsNativeLocation = Boolean(userPosition && !spoofedLocation);
  const userHeading = useUserHeading(showsNativeLocation);
  const [latitudeDelta, setLatitudeDelta] = useState(initialRegion.latitudeDelta);
  const [mapHeight, setMapHeight] = useState(Dimensions.get("window").height);
  const [mapHeading, setMapHeading] = useState(0);
  // Use the same native fix as the blue dot, not the slower Expo location watch.
  const [nativeUserPosition, setNativeUserPosition] = useState<GeoCoordinate | null>(null);
  const arrowPosition = nativeUserPosition ?? userPosition;
  const facingArrow =
    showsNativeLocation && arrowPosition && userHeading !== null
      ? headingArrow(arrowPosition, userHeading, headingArrowRadius(latitudeDelta, mapHeight))
      : null;

  useEffect(() => {
    if (!userPosition) setNativeUserPosition(null);
  }, [userPosition]);

  const hasRoomAt = (point: GeoCoordinate | undefined) => {
    if (!point || !rooms) {
      return false;
    }
    return Object.values(rooms).some((room) => isInPolygon(point, room.points[0] ?? []));
  };

  useEffect(() => {
    if (!camera || !cameraIntent || !mapRef.current) {
      return;
    }
    if (lastCameraIntent.current === cameraIntent) {
      return;
    }
    lastCameraIntent.current = cameraIntent;
    mapRef.current.animateCamera(cameraForRegion(camera, Dimensions.get("window")), {
      duration: 400,
    });
  }, [cameraIntent, camera, mapRef]);

  const progressLines =
    !shuttleActive && completedLine && remainingLine
      ? { completed: completedLine, remaining: remainingLine }
      : null;
  const hasShuttleLayers = Boolean(shuttle?.routeIds.length);
  const walkingZIndex = hasShuttleLayers ? 5 : undefined;

  const updateMapHeading = useCallback(() => {
    if (!hasShuttleLayers || Platform.OS !== "ios" || !mapRef.current) return;
    const request = ++headingRequest.current;
    void mapRef.current
      .getCamera()
      .then(({ heading }) => {
        if (request === headingRequest.current) setMapHeading(heading);
      })
      .catch(() => {
        // Leave the previous heading if native camera data is unavailable.
      });
  }, [hasShuttleLayers, mapRef]);

  useEffect(() => {
    updateMapHeading();
  }, [updateMapHeading]);

  return (
    <MapView
      ref={mapRef}
      className="absolute inset-0"
      initialRegion={initialRegion}
      cameraZoomRange={cameraZoomRange}
      maxZoomLevel={Platform.OS === "ios" ? iosMaxZoomLevel : undefined}
      showsUserLocation={showsNativeLocation}
      onUserLocationChange={({ nativeEvent }) => {
        const coordinate = nativeEvent.coordinate;
        if (
          showsNativeLocation &&
          coordinate &&
          Number.isFinite(coordinate.latitude) &&
          Number.isFinite(coordinate.longitude)
        ) {
          setNativeUserPosition({
            latitude: coordinate.latitude,
            longitude: coordinate.longitude,
          });
        }
      }}
      showsBuildings={false}
      pitchEnabled={false}
      onPress={(event) => {
        if (
          event.nativeEvent.action === "marker-press" ||
          Date.now() - lastFeaturePressAt.current < 150
        ) {
          return;
        }
        onPressMap?.();
      }}
      onLongPress={shuttleActive ? undefined : (event) => onLongPress(event.nativeEvent.coordinate)}
      onLayout={(event) => setMapHeight(event.nativeEvent.layout.height)}
      onRegionChange={(region) => setLatitudeDelta(region.latitudeDelta)}
      onRegionChangeComplete={(region) => {
        setLatitudeDelta(region.latitudeDelta);
        updateMapHeading();
        onRegionChangeComplete(region);
      }}
    >
      {buildings
        ? Object.entries(buildings).map(([code, building]) => {
            const outer = ring(building.shape[0]);
            if (outer.length < 3) {
              return null;
            }
            const selected = code === selectedBuilding;
            return (
              <Polygon
                key={code}
                coordinates={outer}
                holes={building.shape
                  .slice(1)
                  .map((hole) => ring(hole))
                  .filter((hole) => hole.length >= 3)}
                tappable={!shuttleActive}
                onPress={
                  shuttleActive
                    ? undefined
                    : (event) => {
                        lastFeaturePressAt.current = Date.now();
                        if (hasRoomAt(event.nativeEvent.coordinate)) {
                          return;
                        }
                        onSelectBuilding(code);
                      }
                }
                strokeColor={selected ? theme.green : "#475569"}
                fillColor={selected ? "rgba(14,160,65,0.22)" : "rgba(100,116,139,0.24)"}
                strokeWidth={selected ? 2.5 : 1}
              />
            );
          })
        : null}
      {rooms
        ? Object.entries(rooms).map(([roomKey, room]) => {
            const roomName = roomKey.includes(":")
              ? roomKey.slice(roomKey.indexOf(":") + 1)
              : roomKey;
            const outer = ring(room.points[0]);
            if (outer.length < 3) {
              return null;
            }
            const colors = getRoomTypeDetails(room.type);
            const selected =
              roomName === selectedRoom &&
              (!selectedBuilding || room.floor.buildingCode === selectedBuilding);
            return (
              <Polygon
                key={room.id || roomKey}
                coordinates={outer}
                holes={room.points
                  .slice(1)
                  .map((hole) => ring(hole))
                  .filter((hole) => hole.length >= 3)}
                tappable
                onPress={() => {
                  lastFeaturePressAt.current = Date.now();
                  onSelectRoom(room.floor.buildingCode, roomName);
                }}
                strokeColor={selected ? "#d97706" : solid(colors.border)}
                fillColor={solid(colors.background)}
                strokeWidth={selected ? 3 : 1}
              />
            );
          })
        : null}
      {roomLabels
        ? roomLabels.map((label) => {
            const selected =
              label.roomName === selectedRoom &&
              (!selectedBuilding || label.buildingCode === selectedBuilding);
            return (
              <Marker
                key={`room-label-${label.key}`}
                coordinate={label.coordinate}
                anchor={{ x: 0.5, y: 0.5 }}
                onPress={() => {
                  lastFeaturePressAt.current = Date.now();
                  onSelectRoom(label.buildingCode, label.roomName);
                }}
                tracksViewChanges={false}
              >
                <View className="items-center max-w-[76px] px-[2px]">
                  <Text
                    className={`text-[11px] tracking-[0.1px] text-center [text-shadow:0_0_3px_rgba(255,255,255,0.95)] ${selected ? "text-[#9a3412] font-inter-bold" : "text-ink font-inter-semibold"}`}
                    numberOfLines={1}
                  >
                    {label.roomName}
                  </Text>
                  {label.alias ? (
                    <Text
                      className="text-[#334155] text-[9.5px] font-inter-italic leading-[11px] text-center [text-shadow:0_0_3px_rgba(255,255,255,0.95)]"
                      numberOfLines={2}
                    >
                      {label.alias}
                    </Text>
                  ) : null}
                </View>
              </Marker>
            );
          })
        : null}
      {buildings
        ? Object.entries(buildings).map(([code, building]) => {
            if (rooms && Object.keys(rooms).length > 0 && code === selectedBuilding) {
              return null;
            }
            return (
              <Marker
                key={`${code}-label`}
                coordinate={{
                  latitude: building.labelLatitude,
                  longitude: building.labelLongitude,
                }}
                onPress={() => {
                  lastFeaturePressAt.current = Date.now();
                  onSelectBuilding(code);
                }}
                tracksViewChanges={false}
              >
                <View className="items-center bg-[#525C68] border-white rounded-[15px] border-[1.5px] h-[30px] w-[30px] justify-center px-[2px]">
                  <Text
                    className="text-white text-[9.5px] font-inter-bold tracking-[-0.3px]"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {code}
                  </Text>
                </View>
              </Marker>
            );
          })
        : null}
      {shuttle && hasShuttleLayers ? (
        <ShuttleMapLayers
          overlay={shuttle}
          latitudeDelta={latitudeDelta}
          mapHeight={mapHeight}
          heading={mapHeading}
          onFeaturePress={() => {
            lastFeaturePressAt.current = Date.now();
          }}
        />
      ) : null}
      {progressLines ? (
        <>
          {progressLines.completed.length > 1 ? (
            <Polyline
              coordinates={progressLines.completed}
              strokeColor="#94a3b8"
              strokeWidth={5}
              zIndex={walkingZIndex}
            />
          ) : null}
          {progressLines.remaining.length > 1 ? (
            <Polyline
              coordinates={progressLines.remaining}
              strokeColor={theme.green}
              strokeWidth={5}
              zIndex={walkingZIndex}
            />
          ) : null}
        </>
      ) : !shuttleActive && line.length > 1 ? (
        <Polyline
          coordinates={line}
          strokeColor={theme.green}
          strokeWidth={5}
          zIndex={walkingZIndex}
        />
      ) : null}
      {spoofedLocation ? (
        <Marker coordinate={spoofedLocation} title="GHC (test location)" pinColor="#007AFF" />
      ) : null}
      {facingArrow ? (
        <Polygon
          coordinates={facingArrow}
          fillColor="#007AFF"
          strokeColor="#ffffff"
          strokeWidth={1.5}
          tappable={false}
          zIndex={10}
        />
      ) : null}
    </MapView>
  );
};
