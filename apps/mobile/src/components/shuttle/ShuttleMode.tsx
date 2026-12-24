import { ChevronLeft } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { theme } from "@/theme";
import { ShuttleRouteCard, ShuttleSearch } from "./ShuttleChrome";
import { ShuttleStopDetails, ShuttleVehicleDetails } from "./ShuttleDetails";
import type { useShuttleMode } from "./useShuttleMode";

export function ShuttleMode({
  mode,
  top,
  bottom,
}: {
  mode: ReturnType<typeof useShuttleMode>;
  top: number;
  bottom: number;
}) {
  if (!mode.active || !mode.account) return null;
  const { network, selectedRoute, selectedVehicle, selectedStop, upcoming } = mode;
  const stopDataMatches = upcoming.data?.networkVersion === network.data?.version;
  const liveUnavailable =
    mode.live.isError || (mode.live.data !== undefined && mode.live.data.status !== "fresh");
  return (
    <>
      {mode.view.kind !== "route" ? (
        <ShuttleSearch
          top={top}
          availableHeight={Math.max(100, mode.size.height - top - bottom - 64)}
          query={mode.query}
          onQuery={mode.setQuery}
          onBack={mode.back}
          searching={mode.view.kind === "search"}
          onBrowse={mode.browse}
          routes={mode.routes}
          added={mode.added}
          expanded={mode.expanded}
          onToggle={mode.toggle}
          onRemove={mode.stack.remove}
          onSelect={mode.select}
          notice={liveUnavailable}
          networkError={network.isError && !network.data}
          stackError={mode.stack.error}
          pending={!network.data || mode.stack.ids === null}
          onNetworkRetry={() => {
            void network.refetch();
          }}
          onStackRetry={mode.stack.retry}
        />
      ) : (
        <View
          pointerEvents="box-none"
          className="absolute left-4 right-4 z-20 flex-row items-center gap-2"
          style={{ top }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to shuttle search"
            onPress={mode.back}
            className="h-12 w-12 items-center justify-center rounded-full bg-paper shadow-map-search"
          >
            <ChevronLeft size={22} color={theme.muted} />
          </Pressable>
          {liveUnavailable ? (
            <View className="rounded-full bg-paper px-3 py-2">
              <Text className="font-sans text-[12px] text-muted">Live updates unavailable</Text>
            </View>
          ) : null}
        </View>
      )}
      <View className="absolute inset-0 z-[21]" pointerEvents="box-none">
        {selectedRoute && !mode.detail ? (
          <ShuttleRouteCard
            key={selectedRoute.id}
            route={selectedRoute}
            timezone={network.data?.timezone ?? "America/New_York"}
            account={mode.account}
            foreground={mode.foreground}
            now={mode.now}
            top={top}
            bottom={bottom}
            windowHeight={mode.size.height}
            added={mode.added.some(({ id }) => id === selectedRoute.id)}
            canAdd={mode.stack.ids !== null}
            saveError={mode.stack.error}
            onAdd={() => mode.stack.add(selectedRoute.id)}
            onRetrySave={mode.stack.retry}
            onClose={mode.back}
          />
        ) : null}
        {selectedStop ? (
          <ShuttleStopDetails
            stop={selectedStop}
            visits={stopDataMatches ? upcoming.data?.visits : undefined}
            routes={mode.routes}
            error={upcoming.isError}
            onRetry={() => {
              void upcoming.refetch();
            }}
            onClose={mode.closeDetail}
            bottom={bottom}
          />
        ) : null}
        {selectedVehicle ? (
          <ShuttleVehicleDetails
            vehicle={selectedVehicle}
            route={mode.routes.find(({ id }) => id === selectedVehicle.routeId)}
            stop={network.data?.stops.find(({ id }) => id === selectedVehicle.stopId)}
            now={mode.now}
            onClose={mode.closeDetail}
            bottom={bottom}
          />
        ) : null}
      </View>
    </>
  );
}
