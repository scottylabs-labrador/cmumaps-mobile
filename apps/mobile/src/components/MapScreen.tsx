import { Search, X } from "lucide-react-native";
import type { GeoCoordinate, PrinterCapability } from "@cmumaps/common";
import { router, useGlobalSearchParams, usePathname, useRootNavigationState } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { BackHandler, Dimensions, Keyboard, Pressable, Share, TextInput, View } from "react-native";
import type { Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBuildings, useFloorplan, useFloorplans, usePrinter } from "@/api/client";
import { signOut } from "@/auth/client";
import { AboutPanel } from "@/components/AboutPanel";
import { AccountDial, SettingsCard } from "@/components/AccountControls";
import { CampusMap } from "@/components/CampusMap";
import { FloorSwitcher } from "@/components/FloorSwitcher";
import { FloorplansUnavailable } from "@/components/FloorplansUnavailable";

import { NavHeader, NavPanel, StepsSheet, TurnByTurnBanner } from "@/components/NavigationChrome";
import { PlaceSheet } from "@/components/PlaceSheet";
import { PrinterTag } from "@/components/PrinterTag";
import { ReportSheet } from "@/components/ReportSheet";
import { SearchResults } from "@/components/SearchResults";
import { useDistancePreferences } from "@/distancePreferences";
import { env } from "@/env";
import { useRoutes } from "@/hooks/useRoutes";
import { useShakeGesture } from "@/hooks/useShakeGesture";
import { requestUserLocation, useUserLocation } from "@/hooks/useUserLocation";
import { useSignedInUser } from "@/hooks/useWaypoint";
import {
  type FloorRef,
  focusedRouteParams,
  formatFloorCode,
  parseCampusTarget,
  preservePrinterWaypointParams,
  printerTargetFromRouteParams,
  targetBuildingCode,
  targetFocusedFloor,
  targetHref,
  targetMappedRoom,
  targetPath,
  targetShareUrl,
  targetSubtitle,
  targetTitle,
  targetWaypointToken,
} from "@/lib/campusTarget";
import {
  deriveCamera,
  deriveChromeVisibility,
  floorplansUnavailable,
  mapFloorAfterClosingPlaceSheet,
  nearbyRoomSearchPosition,
  resolveNavigationStep,
  resolveViewportFloor,
  visibleAdjacentFloorCodes,
  visibleRoomLabels,
} from "@/lib/mapSession";
import { useMapStore } from "@/store";
import { placeSheetKey } from "@/lib/placeSheet";
import { theme } from "@/theme";

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export const MapScreen = () => {
  const insets = useSafeAreaInsets();
  const decodedPathname = usePathname();
  const rawParams = focusedRouteParams(useRootNavigationState());
  const params = preservePrinterWaypointParams(useGlobalSearchParams(), rawParams);
  const src = one(params.src) ?? "";
  const dst = one(params.dst) ?? "";
  const floorParam = one(params.floor) ?? "";

  const [navEdit, setNavEdit] = useState<"src" | "dst" | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [printerFilters, setPrinterFilters] = useState<PrinterCapability[] | null>(null);
  const [reportAboveAbout, setReportAboveAbout] = useState(false);
  const [exitingPanel, setExitingPanel] = useState<"about" | "place" | "nav" | null>(null);
  const [mapFloor, setMapFloor] = useState<FloorRef | null>(null);
  const [viewRegion, setViewRegion] = useState<Region | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [floorplanTooltipKey, setFloorplanTooltipKey] = useState(0);
  const [preserveFloorViewport, setPreserveFloorViewport] = useState(false);

  const sheet = useMapStore((state) => state.sheet);
  const setSheet = useMapStore((state) => state.setSheet);
  const activeModal = useMapStore((state) => state.activeModal);
  const openModal = useMapStore((state) => state.openModal);
  const closeModal = useMapStore((state) => state.closeModal);
  const toggleDial = useMapStore((state) => state.toggleDial);
  const searchOpen = useMapStore((state) => state.searchOpen);
  const setSearchOpen = useMapStore((state) => state.setSearchOpen);
  const searchQuery = useMapStore((state) => state.searchQuery);
  const setSearchQuery = useMapStore((state) => state.setSearchQuery);
  const navigating = useMapStore((state) => state.navigating);
  const startNavigation = useMapStore((state) => state.startNavigation);
  const stepNavigation = useMapStore((state) => state.stepNavigation);
  const jumpToStep = useMapStore((state) => state.jumpToStep);
  const instructionIndex = useMapStore((state) => state.instructionIndex);
  const selectedRoute = useMapStore((state) => state.selectedRoute);
  const setSelectedRoute = useMapStore((state) => state.setSelectedRoute);
  const userPosition = useMapStore((state) => state.userPosition);
  const resetNav = useMapStore((state) => state.resetNav);
  const distanceUnit = useDistancePreferences((state) => state.unit);
  const setDistanceUnit = useDistancePreferences((state) => state.setUnit);

  useUserLocation();
  const { user } = useSignedInUser();
  useShakeGesture(
    () => {
      if (activeModal === "about") setReportAboveAbout(true);
      else openModal("report");
    },
    activeModal !== "report" && !reportAboveAbout,
  );

  const buildings = useBuildings();
  const parsedTarget =
    printerTargetFromRouteParams(rawParams?.path) ??
    parseCampusTarget(decodedPathname, buildings.data, floorParam, { decodedPath: true });
  const pathname = parsedTarget.kind === "printer" ? targetPath(parsedTarget) : decodedPathname;
  const printer = usePrinter(parsedTarget.kind === "printer" ? parsedTarget.id : null);
  const target =
    parsedTarget.kind === "printer" && printer.data
      ? { ...parsedTarget, details: printer.data }
      : parsedTarget;
  const mappedRoom = targetMappedRoom(target);
  const sheetKey = placeSheetKey(target);
  const floor = targetFocusedFloor(target, buildings.data);
  const activeFloor = floor ?? mapFloor;
  const targetBuilding = targetBuildingCode(target);
  const buildingCode = targetBuilding ?? activeFloor?.buildingCode ?? floor?.buildingCode;
  const building = buildingCode ? buildings.data?.[buildingCode] : undefined;
  const floorCode = activeFloor ? formatFloorCode(activeFloor) : null;
  const rooms = useFloorplan(floorCode);

  const screenWidth = Dimensions.get("window").width;
  const switcherResolution =
    !mappedRoom && viewRegion
      ? resolveViewportFloor(buildings.data, viewRegion, screenWidth, activeFloor)
      : null;
  const switcherFloor =
    switcherResolution?.kind === "floor" ? switcherResolution.floor : activeFloor;
  const switcherBuilding = switcherFloor ? buildings.data?.[switcherFloor.buildingCode] : building;
  const inViewFloorCodes = visibleAdjacentFloorCodes(
    buildings.data,
    viewRegion,
    screenWidth,
    buildingCode,
    activeFloor,
  );
  const inViewFloorplans = useFloorplans(inViewFloorCodes, inViewFloorCodes.length > 0);
  const mergedRooms = (() => {
    const base = rooms.data;
    if (inViewFloorCodes.length === 0) {
      return base;
    }
    const merged: Record<string, NonNullable<typeof base>[string]> = {};
    if (base) {
      for (const [roomName, room] of Object.entries(base)) {
        merged[`${room.floor.buildingCode}:${roomName}`] = room;
      }
    }
    for (const result of inViewFloorplans) {
      if (result.data) {
        for (const [roomName, room] of Object.entries(result.data)) {
          merged[`${room.floor.buildingCode}:${roomName}`] = room;
        }
      }
    }
    return Object.keys(merged).length > 0 ? merged : base;
  })();
  const roomLabels = visibleRoomLabels(mergedRooms, viewRegion, screenWidth, mappedRoom);

  const { start, end, plan } = useRoutes(src, dst, selectedRoute, distanceUnit);
  const navOpen = Boolean(src || dst);
  const step = resolveNavigationStep(
    plan.activeRoute,
    instructionIndex,
    navigating,
    undefined,
    distanceUnit,
  );
  const camera = deriveCamera({
    target,
    buildings: buildings.data,
    rooms: rooms.data,
    navOpen,
    navigating,
    plan,
    step,
    instructionIndex,
    src,
    dst,
    focusKey,
  });
  const preserveViewport = preserveFloorViewport;

  useEffect(() => {
    setSheet("default");
  }, [sheetKey, setSheet]);

  useEffect(() => {
    setPreserveFloorViewport(false);
  }, [navigating, instructionIndex, selectedRoute, src, dst]);

  useEffect(() => {
    if (!step.stepFloor) {
      return;
    }
    const nextFloor = step.stepFloor;
    setMapFloor((current) =>
      current?.buildingCode === nextFloor.buildingCode && current.floor === nextFloor.floor
        ? current
        : nextFloor,
    );
  }, [step.stepFloor]);

  const open = useCallback(
    (path: string, nextSrc = src, nextDst = dst, preserveViewport = false) => {
      setPreserveFloorViewport(preserveViewport);
      router.replace(targetHref(path, nextSrc || undefined, nextDst || undefined));
      setSearchOpen(false);
      setSearchQuery("");
      setPrinterFilters(null);
    },
    [dst, setSearchOpen, setSearchQuery, src],
  );

  const selectBuilding = (code: string) => {
    setFocusKey((key) => key + 1);
    if (activeModal === "about" || exitingPanel === "about") {
      setExitingPanel("about");
    }
    open(`/${code}`);
  };
  const selectFloor = (code: string, level: string) => {
    // The floor dial changes the visible floor, not the map's camera.
    open(`/${code}-${level}`, src, dst, true);
  };
  const selectRoom = (code: string, roomName: string) => {
    setFocusKey((key) => key + 1);
    if (activeModal === "about" || exitingPanel === "about") {
      setExitingPanel("about");
    }
    open(`/${code}-${roomName}`);
  };

  const onRegionChangeComplete = (region: Region) => {
    setViewRegion(region);
    const focused = resolveViewportFloor(buildings.data, region, screenWidth, activeFloor);
    if (
      !navOpen &&
      (target.kind === "building" || target.kind === "floor") &&
      focused.kind === "floor" &&
      (focused.floor.buildingCode !== target.buildingCode ||
        (target.kind === "floor" && focused.floor.floor !== target.floor))
    ) {
      open(`/${formatFloorCode(focused.floor)}`, src, dst, true);
    }
    setMapFloor((current) => {
      const resolved = resolveViewportFloor(buildings.data, region, screenWidth, current);
      if (resolved.kind === "none") return null;
      return current?.buildingCode === resolved.floor.buildingCode &&
        current.floor === resolved.floor.floor
        ? current
        : resolved.floor;
    });
  };

  const searchTop = insets.top + 12;
  const selectedTargetTitle =
    target.kind !== "home" && target.kind !== "pending"
      ? targetTitle(target, buildings.data, rooms.data)
      : "";
  const showSearchResults = searchOpen;
  const startPrinterSearch = () => {
    setSearchQuery("printer");
    setPrinterFilters([]);
    setSearchOpen(true);
    Keyboard.dismiss();
  };
  const showFloorplansUnavailable =
    !showSearchResults && floorplansUnavailable(buildings.data, viewRegion, screenWidth);
  const chrome = deriveChromeVisibility({
    target,
    navOpen,
    navigating,
    showSearchResults,
    searchQuery,
    activeModal,
    hasBuilding: Boolean(switcherBuilding),
  });

  const clearSearch = useCallback(() => {
    setSearchQuery("");
    setPrinterFilters(null);
    setSearchOpen(false);
    setSearchFocused(false);
    setNavEdit(null);
    Keyboard.dismiss();
  }, [setSearchOpen, setSearchQuery]);

  const exitNavigation = useCallback(() => {
    clearSearch();
    resetNav();
    open(pathname, "", "");
  }, [clearSearch, open, pathname, resetNav]);

  // Keep `closing` true until the live panel is gone. Clearing exitingPanel in
  // onClose before the route/modal update lands lets the sheet spring back up.
  useEffect(() => {
    if (!exitingPanel) return;
    if (chrome.bottomPanel === exitingPanel) return;
    setExitingPanel(null);
  }, [chrome.bottomPanel, exitingPanel]);

  useEffect(() => {
    if (!navOpen) {
      return;
    }
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (showSearchResults) {
        clearSearch();
        return true;
      }
      exitNavigation();
      return true;
    });
    return () => subscription.remove();
  }, [clearSearch, exitNavigation, navOpen, showSearchResults]);

  useEffect(() => {
    if (!chrome.showDialBackdrop || reportAboveAbout) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      closeModal();
      return true;
    });
    return () => subscription.remove();
  }, [chrome.showDialBackdrop, closeModal, reportAboveAbout]);

  useEffect(() => {
    if (chrome.bottomPanel !== "place" || navOpen || activeModal !== "none") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (showSearchResults) {
        clearSearch();
      } else if (sheet !== "collapsed") {
        setSheet(sheet === "expanded" ? "default" : "collapsed");
      } else {
        setMapFloor((current) => mapFloorAfterClosingPlaceSheet(activeFloor, current));
        open("/", src, dst, true);
      }
      return true;
    });
    return () => subscription.remove();
  }, [
    activeFloor,
    activeModal,
    chrome.bottomPanel,
    clearSearch,
    dst,
    navOpen,
    open,
    setSheet,
    sheet,
    showSearchResults,
    src,
  ]);

  return (
    <View className="flex-1">
      <CampusMap
        buildings={buildings.data}
        rooms={mergedRooms}
        roomLabels={roomLabels}
        line={plan.line}
        completedLine={step.progressLines?.completed}
        remainingLine={step.progressLines?.remaining}
        selectedBuilding={buildingCode}
        selectedRoom={mappedRoom?.roomName}
        userPosition={userPosition}
        camera={preserveViewport ? null : camera.region}
        cameraIntent={preserveViewport ? "" : camera.intent}
        onSelectBuilding={selectBuilding}
        onSelectRoom={(roomBuildingCode, roomName) => {
          const code = roomBuildingCode || targetBuilding || buildingCode;
          if (code) {
            selectRoom(code, roomName);
          }
        }}
        onPressMap={() => {
          setFloorplanTooltipKey((key) => key + 1);
          clearSearch();
          if (chrome.bottomPanel === "about" || exitingPanel === "about") {
            setExitingPanel("about");
            // Clear a building selected while About was open so map dismiss
            // does not reveal a place card after About finishes exiting.
            if (!navigating && target.kind !== "home" && target.kind !== "pending") {
              setMapFloor((current) => mapFloorAfterClosingPlaceSheet(activeFloor, current));
              open("/", src, dst, true);
            }
            return;
          }
          if (chrome.bottomPanel === "place") {
            setExitingPanel("place");
            closeModal();
            return;
          }
          if (chrome.bottomPanel === "nav") {
            setExitingPanel("nav");
            closeModal();
            return;
          }
          closeModal();
        }}
        onLongPress={(coordinate: GeoCoordinate) =>
          open(`/${coordinate.latitude},${coordinate.longitude}`)
        }
        onRegionChangeComplete={onRegionChangeComplete}
      />

      {navigating && step.instructions.length > 0 ? (
        // Runtime safe-area inset determines the overlay's vertical position.
        <View className="absolute left-[16px] right-[16px] z-[20]" style={{ top: searchTop }}>
          <TurnByTurnBanner
            instructions={step.instructions}
            distanceUnit={distanceUnit}
            index={instructionIndex}
            destinationLabel={end.label || "Destination"}
            buildingLabel={
              end.buildingCode
                ? buildings.data?.[end.buildingCode]?.name
                : (targetBuilding ?? buildingCode)
            }
            onPrev={() => stepNavigation(-1, step.instructions.length)}
            onNext={() => stepNavigation(1, step.instructions.length)}
          />
        </View>
      ) : navOpen ? (
        <View className="absolute left-[16px] right-[16px] z-[20]" style={{ top: searchTop }}>
          <NavHeader
            src={src}
            startLabel={start.label}
            endLabel={end.label}
            userLocationAvailable={Boolean(userPosition)}
            editingField={navEdit}
            searchQuery={searchQuery}
            onBack={exitNavigation}
            onFocusField={(field) => {
              setNavEdit(field);
              setPrinterFilters(null);
              setSearchOpen(true);
              setSearchQuery("");
            }}
            onChangeQuery={(field, value) => {
              setNavEdit(field);
              setPrinterFilters(null);
              setSearchQuery(value);
              setSearchOpen(true);
            }}
            onClearStart={() => {
              setPrinterFilters(null);
              if (navEdit === "src" && searchQuery.length > 0) {
                setSearchQuery("");
              } else {
                open(pathname, "", dst);
                setNavEdit("src");
                setSearchOpen(true);
                setSearchQuery("");
              }
            }}
            onSwap={() => {
              clearSearch();
              open(pathname, dst, src);
            }}
          />
        </View>
      ) : (
        <View className="absolute left-[16px] right-[16px] z-[20]" style={{ top: searchTop }}>
          <View className="shadow-map-search h-[48px] flex-row items-center rounded-[100px] bg-paper pl-[16px] pr-[14px]">
            <View className="mr-[10px]">
              <Search strokeWidth={2} size={19} color={theme.muted} />
            </View>
            <TextInput
              value={searchFocused || searchQuery.length > 0 ? searchQuery : selectedTargetTitle}
              placeholder="Search..."
              placeholderTextColor={theme.subtle}
              className="font-sans flex-1 py-[10px] text-[16px] text-ink"
              onFocus={() => {
                setNavEdit(null);
                setSearchOpen(true);
                setSearchFocused(true);
              }}
              onBlur={() => setSearchFocused(false)}
              onChangeText={(value) => {
                setPrinterFilters(null);
                setSearchQuery(value);
                setSearchOpen(true);
              }}
            />
            {searchFocused || searchQuery.length > 0 || selectedTargetTitle ? (
              <Pressable
                accessibilityLabel={
                  selectedTargetTitle && !searchFocused ? "Clear selection" : "Clear search"
                }
                onPress={() => {
                  if (searchFocused || searchQuery.length > 0) {
                    clearSearch();
                  } else {
                    setMapFloor(null);
                    open("/", src, dst, true);
                  }
                }}
                hitSlop={8}
                className="h-[28px] w-[28px] items-center justify-center"
              >
                <X strokeWidth={2} size={18} color={theme.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      )}

      {showFloorplansUnavailable && !(chrome.bottomPanel === "place" && sheet === "expanded") ? (
        // Runtime window height anchors the floor controls to the current viewport.
        <View
          className="absolute left-[36px] z-[16]"
          style={{ top: Math.round(Dimensions.get("window").height * 0.34) + 81 }}
        >
          <FloorplansUnavailable key={floorplanTooltipKey} region={viewRegion} />
        </View>
      ) : chrome.showFloorSwitcher &&
        switcherBuilding &&
        !(chrome.bottomPanel === "place" && sheet === "expanded") ? (
        <View
          className="absolute left-[-120px] z-[16]"
          style={{ top: Math.round(Dimensions.get("window").height * 0.34) }}
        >
          <FloorSwitcher
            floors={switcherBuilding.floors}
            current={switcherFloor?.floor}
            onSelect={(level) => selectFloor(switcherBuilding.code, level)}
          />
        </View>
      ) : null}

      {chrome.showDialBackdrop ? (
        <Pressable
          accessibilityLabel="Close menu"
          className="absolute inset-0 z-[24] bg-shadow/[0.28]"
          onPress={closeModal}
        />
      ) : null}

      {activeModal === "account" ? (
        <SettingsCard
          name={user?.name}
          email={user?.email}
          distanceUnit={distanceUnit}
          onDistanceUnitChange={setDistanceUnit}
          onSignOut={() => {
            closeModal();
            signOut().catch(() => undefined);
          }}
        />
      ) : null}

      {chrome.showAccountDial ? (
        // Runtime safe-area inset keeps the account dial above the home indicator.
        <View
          className="absolute left-[10px] z-[25]"
          style={{ bottom: insets.bottom + 36 }}
          pointerEvents="box-none"
        >
          <AccountDial
            state={
              activeModal === "account" ? "settings" : activeModal === "dial" ? "open" : "closed"
            }
            onToggle={activeModal === "account" ? closeModal : toggleDial}
            onSettings={() => openModal(activeModal === "account" ? "dial" : "account")}
            onAbout={() => openModal("about")}
          />
        </View>
      ) : null}

      <StepsSheet
        visible={activeModal === "steps" && navigating}
        plan={plan}
        distanceUnit={distanceUnit}
        summary={step.summary}
        index={instructionIndex}
        destinationLabel={end.label || "Destination"}
        onSelectStep={(stepIdx) => jumpToStep(stepIdx, step.instructions.length)}
        onClose={closeModal}
        onEnd={exitNavigation}
      />

      <ReportSheet
        visible={activeModal === "report" || reportAboveAbout}
        context={{
          path: targetHref(pathname, src || undefined, dst || undefined),
        }}
        onDismiss={() => {
          if (reportAboveAbout) setReportAboveAbout(false);
          else closeModal();
        }}
      />

      <View
        pointerEvents="box-none"
        className={
          chrome.bottomPanel === "place" || exitingPanel === "place"
            ? "absolute bottom-0 left-0 right-0 top-0 z-[17]"
            : "absolute bottom-0 left-0 right-0 z-[17]"
        }
      >
        {chrome.bottomPanel === "about" || exitingPanel === "about" ? (
          <AboutPanel
            visible
            closing={exitingPanel === "about"}
            onClose={closeModal}
            onReport={() => setReportAboveAbout(true)}
          />
        ) : chrome.bottomPanel === "nav" || exitingPanel === "nav" ? (
          <NavPanel
            plan={plan}
            summary={step.summary}
            navigating={navigating}
            closing={exitingPanel === "nav"}
            onSelect={setSelectedRoute}
            onGo={startNavigation}
            onOpenSteps={() => openModal("steps")}
            onEnd={exitNavigation}
            onClose={exitNavigation}
          />
        ) : chrome.bottomPanel === "place" || exitingPanel === "place" ? (
          <PlaceSheet
            key={sheetKey}
            target={target}
            printerUnavailable={printer.isError}
            title={targetTitle(target, buildings.data, rooms.data)}
            subtitle={targetSubtitle(target, buildings.data, rooms.data)}
            roomType={target.kind === "room" ? rooms.data?.[target.roomName]?.type : undefined}
            sheet={sheet}
            top={searchTop + 84}
            closing={exitingPanel === "place"}
            onChange={setSheet}
            onClose={() => {
              setMapFloor((current) => mapFloorAfterClosingPlaceSheet(activeFloor, current));
              open("/", src, dst, true);
            }}
            onDirections={() => {
              const nextDst = targetWaypointToken(target);
              if (!nextDst) {
                return;
              }
              if (!userPosition) {
                requestUserLocation().catch(() => undefined);
              }
              resetNav();
              open(pathname, "user", nextDst);
            }}
            onShare={() => {
              Share.share({
                message: targetShareUrl(
                  target,
                  { src: src || undefined, dst: dst || undefined },
                  env.webOrigin,
                ),
              }).catch(() => undefined);
            }}
          />
        ) : null}
      </View>

      {(!navOpen || showSearchResults) && !(navigating && step.instructions.length > 0) ? (
        <View className="absolute inset-0 z-[18]" pointerEvents="box-none">
          {showSearchResults ? (
            <Pressable className="absolute inset-0" onPress={clearSearch} />
          ) : null}
          {/* Runtime safe-area inset and navigation state determine dropdown placement. */}
          <View
            className="absolute left-[16px] right-[16px] gap-[8px]"
            style={{ top: navOpen ? searchTop + 158 : searchTop + 56 }}
            pointerEvents="box-none"
          >
            <View className="absolute left-0 right-0 top-0" pointerEvents="box-none">
              <PrinterTag visible={chrome.showSearchTags} onPress={startPrinterSearch} />
            </View>
            {showSearchResults ? (
              <SearchResults
                query={searchQuery}
                userPosition={userPosition}
                printerFilters={
                  searchQuery.trim().toLowerCase() === "printer" ? printerFilters : null
                }
                onToggleCapability={(capability) => {
                  setPrinterFilters((current) =>
                    current?.includes(capability)
                      ? current.filter((item) => item !== capability)
                      : [...(current ?? []), capability],
                  );
                }}
                nearbyPosition={nearbyRoomSearchPosition(navEdit, searchQuery, userPosition)}
                showYourLocation={navEdit !== null}
                pickingWaypoint={navEdit !== null || (Boolean(src) && !dst)}
                onPickWaypoint={(value) => {
                  if (navEdit === "src") {
                    open(pathname, value, dst);
                  } else if (navEdit === "dst") {
                    open(pathname, src, value);
                  } else {
                    open(pathname === "/" ? "/" : pathname, src, value);
                  }
                  clearSearch();
                }}
                onSelectTarget={(nextTarget) => {
                  clearSearch();
                  setFocusKey((key) => key + 1);
                  open(targetPath(nextTarget));
                }}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
};
