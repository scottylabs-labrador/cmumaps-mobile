import { Controller, Get, Path, Query, Response, Route, Security } from "tsoa";
import { z } from "zod";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { HttpError } from "../middleware/errorHandler.ts";
import { type ShuttleLive, getShuttleLive } from "../services/shuttleRealtime.ts";
import {
  type ShuttleUpcoming,
  type ShuttleWeek,
  isoWeekday,
  localShuttleDate,
  mondayOf,
  shuttleWeek,
  upcomingShuttleVisits,
} from "../services/shuttleSchedule.ts";
import { type ShuttleNetwork, shuttleNetworkCache } from "../services/shuttleStatic.ts";

async function requireShuttleNetwork<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    console.error("Cannot load the shuttle network:", error);
    throw new HttpError(503, "Shuttle schedules are unavailable.");
  }
}

@Security(OIDC_AUTH, [])
@Security(BEARER_AUTH, [])
@Route("shuttle")
export class ShuttleController extends Controller {
  @Get("network")
  @Response(503, "Shuttle schedules are unavailable")
  public async network(): Promise<ShuttleNetwork> {
    this.setHeader("Cache-Control", "private, no-cache");
    return requireShuttleNetwork(async () => (await shuttleNetworkCache.get()).network);
  }

  @Get("live")
  @Response(503, "Shuttle schedules are unavailable")
  public async live(): Promise<ShuttleLive> {
    this.setHeader("Cache-Control", "private, no-store");
    return requireShuttleNetwork(getShuttleLive);
  }

  @Get("routes/{routeId}/week")
  @Response(400, "Invalid week start")
  @Response(404, "Unknown shuttle route")
  @Response(503, "Shuttle schedules are unavailable")
  public async week(@Path() routeId: string, @Query() weekStart?: string): Promise<ShuttleWeek> {
    const { network } = await requireShuttleNetwork(() => shuttleNetworkCache.get());
    if (!network.routes.some(({ id }) => id === routeId)) {
      throw new HttpError(404, "Unknown shuttle route.");
    }
    const date = weekStart ?? mondayOf(localShuttleDate(Date.now(), network.timezone));
    if (
      !z.iso.date().safeParse(date).success ||
      isoWeekday(date) !== 1 ||
      Number(date.slice(0, 4)) >= 9999
    ) {
      throw new HttpError(400, "Week start must be a Monday in YYYY-MM-DD format.");
    }
    this.setHeader("Cache-Control", "private, no-cache");
    return shuttleWeek(network, routeId, date);
  }

  @Get("stops/{stopId}/upcoming")
  @Response(400, "Unknown shuttle route")
  @Response(404, "Unknown shuttle stop")
  @Response(503, "Shuttle schedules are unavailable")
  public async upcoming(
    @Path() stopId: string,
    /** Comma-separated route IDs. Omit to include every route. */
    @Query() routeIds?: string,
  ): Promise<ShuttleUpcoming> {
    const index = await requireShuttleNetwork(() => shuttleNetworkCache.get());
    if (!index.stops.has(stopId)) throw new HttpError(404, "Unknown shuttle stop.");
    const available = new Set(index.network.routes.map(({ id }) => id));
    const requested =
      routeIds === undefined ? available : new Set(routeIds.split(",").filter(Boolean));
    if ([...requested].some((id) => !available.has(id)))
      throw new HttpError(400, "Unknown shuttle route.");
    const live = await getShuttleLive(index);
    this.setHeader("Cache-Control", "private, no-store");
    return upcomingShuttleVisits(index.network, live, stopId, requested, Date.now());
  }
}
