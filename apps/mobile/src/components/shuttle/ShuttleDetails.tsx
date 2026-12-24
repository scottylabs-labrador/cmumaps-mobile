import { X } from "lucide-react-native";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import type {
  ShuttleNetwork,
  ShuttleRoute,
  ShuttleStop,
  ShuttleUpcoming,
  ShuttleVehicle,
} from "@/api/client";
import { BottomSheet } from "@/components/BottomSheet";
import { visitTiming } from "@/lib/shuttleSession";
import { theme } from "@/theme";
import { isLastKnownVehicle } from "./shuttleMapState";

interface DetailSheetProps {
  onClose: () => void;
  bottom: number;
}

interface ShuttleStopDetailsProps extends DetailSheetProps {
  stop: ShuttleStop;
  visits: ShuttleUpcoming["visits"] | undefined;
  routes: ShuttleNetwork["routes"];
  error: boolean;
  onRetry: () => void;
}

interface ShuttleVehicleDetailsProps extends DetailSheetProps {
  vehicle: ShuttleVehicle;
  route: ShuttleRoute | undefined;
  stop: ShuttleStop | undefined;
  now: number;
}

const mutedText = "font-sans text-[14px] leading-[20px] text-muted";
const labelText = "font-inter-semibold text-[14px] leading-[20px] text-ink";
const arrivalTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});

function DetailSheet({
  title,
  subtitle,
  onClose,
  bottom,
  children,
}: DetailSheetProps & { title: string; subtitle: string; children: ReactNode }) {
  const { height } = useWindowDimensions();
  return (
    <BottomSheet
      mode="dismiss"
      visible
      dismissLikeCollapsed
      onClose={onClose}
      className="absolute inset-x-0 bottom-0 overflow-hidden rounded-t-[20px] bg-paper"
      style={{ maxHeight: height * 0.72, paddingBottom: bottom }}
      dragHandle={
        <View collapsable={false} className="items-center py-[10px]" accessible={false}>
          <View className="h-[4px] w-[48px] rounded-full bg-line" />
        </View>
      }
    >
      <View className="flex-row items-center gap-3 px-5 pb-2">
        <View className="flex-1">
          <Text
            accessibilityRole="header"
            className="font-inter-semibold text-[20px] leading-[28px] text-ink"
          >
            {title}
          </Text>
          <Text className={mutedText}>{subtitle}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Close ${subtitle.toLowerCase()} details`}
          className="h-[44px] w-[44px] items-center justify-center rounded-full bg-canvas active:bg-black/10"
          onPress={onClose}
        >
          <X size={20} color={theme.ink} />
        </Pressable>
      </View>
      <ScrollView
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}
      >
        {children}
      </ScrollView>
    </BottomSheet>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row flex-wrap items-start justify-between gap-x-3">
      <Text className={mutedText}>{label}</Text>
      <Text className={`shrink ${labelText}`}>{value}</Text>
    </View>
  );
}

function stopRule(type: number, event: "Pickup" | "Drop-off") {
  switch (type) {
    case 1:
      return `${event} not allowed`;
    case 2:
      return `${event}: call operator to arrange`;
    case 3:
      return `${event}: arrange with driver`;
    default:
      return null;
  }
}

export function ShuttleStopDetails({
  stop,
  visits,
  routes,
  error,
  onRetry,
  onClose,
  bottom,
}: ShuttleStopDetailsProps) {
  const routesById = new Map(routes.map((route) => [route.id, route]));
  return (
    <DetailSheet title={stop.name} subtitle="Shuttle stop" onClose={onClose} bottom={bottom}>
      {stop.description ? <Text className={mutedText}>{stop.description}</Text> : null}
      <Text accessibilityRole="header" className={`mb-2 mt-3 ${labelText}`}>
        Upcoming visits
      </Text>
      {error ? (
        <View className="flex-row flex-wrap items-center justify-between gap-x-3">
          <Text accessibilityRole="alert" className={mutedText}>
            {visits?.length
              ? "Could not refresh upcoming visits"
              : "Could not load upcoming visits"}
          </Text>
          <Pressable
            accessibilityRole="button"
            className="min-h-[44px] justify-center rounded-full bg-canvas px-4 active:bg-black/10"
            onPress={onRetry}
          >
            <Text className="font-inter-semibold text-[14px] text-brandDark">Retry</Text>
          </Pressable>
        </View>
      ) : !visits ? (
        <View className="flex-row items-center gap-2">
          <ActivityIndicator color={theme.brandDark} />
          <Text accessibilityLiveRegion="polite" className={mutedText}>
            Loading upcoming visits…
          </Text>
        </View>
      ) : visits.length === 0 ? (
        <Text className={mutedText}>No upcoming visits for the visible routes</Text>
      ) : null}
      {visits?.map((visit) => {
        const { arrival, departure } = visitTiming(visit);
        const route = routesById.get(visit.routeId);
        const skipped = visit.scheduleRelationship === "SKIPPED";
        const rules = [
          stopRule(visit.pickupType, "Pickup"),
          stopRule(visit.dropOffType, "Drop-off"),
        ].filter(Boolean);
        return (
          <View
            key={JSON.stringify([
              visit.routeId,
              visit.tripId,
              visit.sequence,
              visit.arrivalAt,
              visit.departureAt,
            ])}
            className="gap-1 border-t border-line py-[10px]"
          >
            <View className="flex-row flex-wrap items-center justify-between gap-x-3">
              <Text className={labelText}>{route?.name ?? visit.routeId}</Text>
              {skipped || visit.source === "schedule" ? (
                <Text className={mutedText}>{skipped ? "Skipped" : "Scheduled"}</Text>
              ) : null}
            </View>
            {!skipped && arrival !== null ? (
              <DetailRow label="Arrives" value={arrivalTime.format(arrival)} />
            ) : null}
            {!skipped && departure !== null ? (
              <DetailRow label="Departs" value={arrivalTime.format(departure)} />
            ) : null}
            {!skipped && arrival === null && departure === null ? (
              <Text className={mutedText}>Time unavailable</Text>
            ) : null}
            {rules.map((rule) => (
              <Text key={rule} className={mutedText}>
                {rule}
              </Text>
            ))}
          </View>
        );
      })}
    </DetailSheet>
  );
}

const occupancyLabels: Readonly<Record<string, string>> = {
  EMPTY: "Empty",
  MANY_SEATS_AVAILABLE: "Many seats available",
  FEW_SEATS_AVAILABLE: "Few seats available",
  STANDING_ROOM_ONLY: "Standing room only",
  CRUSHED_STANDING_ROOM_ONLY: "Very crowded, standing room only",
  FULL: "Full",
  NOT_ACCEPTING_PASSENGERS: "Not accepting passengers",
  NOT_BOARDABLE: "Boarding unavailable",
};

function updateAge(updatedAt: number, now: number) {
  if (!Number.isFinite(updatedAt) || !Number.isFinite(now)) return null;
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (seconds === 0) return "just now";
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days} ${days === 1 ? "day" : "days"} ago`;
  if (hours > 0) return `${hours} hr ago`;
  if (minutes > 0) return `${minutes} min ago`;
  return `${seconds} sec ago`;
}

export function ShuttleVehicleDetails({
  vehicle,
  route,
  stop,
  now,
  onClose,
  bottom,
}: ShuttleVehicleDetailsProps) {
  const lastKnown = isLastKnownVehicle(vehicle, now);
  const age = updateAge(vehicle.updatedAt, now);
  const { occupancyStatus, speedMetersPerSecond, bearing, currentStatus } = vehicle;
  const occupancy = occupancyStatus ? occupancyLabels[occupancyStatus] : undefined;
  const status =
    currentStatus === "STOPPED_AT"
      ? "At stop"
      : currentStatus === "INCOMING_AT"
        ? "Approaching stop"
        : currentStatus === "IN_TRANSIT_TO"
          ? "In transit"
          : null;
  const stopName = stop?.name ?? vehicle.stopId;
  return (
    <DetailSheet
      title={vehicle.label || `Vehicle ${vehicle.id}`}
      subtitle="Shuttle vehicle"
      onClose={onClose}
      bottom={bottom}
    >
      <View className="gap-2 border-t border-line pt-3">
        <Text
          className={
            lastKnown ? mutedText : "font-inter-medium text-[14px] leading-[20px] text-greenDark"
          }
        >
          {lastKnown
            ? age
              ? `Last seen ${age}`
              : "Last known position"
            : age
              ? `Updated ${age}`
              : "Live"}
        </Text>
        <DetailRow label="Route" value={route?.name ?? vehicle.routeId} />
        {status ? <DetailRow label="Status" value={status} /> : null}
        {stopName ? (
          <DetailRow
            label={currentStatus === "STOPPED_AT" ? "Current stop" : "Next stop"}
            value={stopName}
          />
        ) : null}
        {occupancy ? <DetailRow label="Occupancy" value={occupancy} /> : null}
        {speedMetersPerSecond !== null ? (
          <DetailRow label="Speed" value={`${Math.round(speedMetersPerSecond * 2.236936)} mph`} />
        ) : null}
        {bearing !== null ? (
          <DetailRow label="Bearing" value={`${Math.round(bearing) % 360}°`} />
        ) : null}
      </View>
    </DetailSheet>
  );
}
