import { printerCapabilities, type PrinterCapability, type PrinterDetails } from "@cmumaps/common";
import { Get, Query, Route, Security } from "tsoa";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { HttpError } from "../middleware/errorHandler.ts";
import { DEFAULT_NUM_RESULTS, searchService } from "../services/searchService.ts";
import { isValidSearchPosition } from "../utils/search/rank.ts";
import type { Document } from "../utils/search/types.ts";

const MAX_PAGE_SIZE = 100;

@Security(OIDC_AUTH, [])
@Security(BEARER_AUTH, [])
@Route("search")
export class SearchController {
  @Get("/")
  public async search(
    @Query() query: string,
    @Query() n?: number,
    @Query() lat?: number,
    @Query() lon?: number,
  ): Promise<Document[]> {
    return await searchService.search(query, n, lat, lon);
  }

  @Get("page")
  public async searchPage(
    @Query() query: string,
    @Query() offset = 0,
    @Query() limit = DEFAULT_NUM_RESULTS,
    @Query() lat?: number,
    @Query() lon?: number,
    @Query() scope?: "printer",
    @Query() capabilities?: string,
  ): Promise<{ items: Document[]; nextOffset: number | null }> {
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new HttpError(400, "Offset must be a nonnegative safe integer.");
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
      throw new HttpError(400, `Limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`);
    }
    const requested = capabilities?.split(",") ?? [];
    const isCapability = (value: string): value is PrinterCapability =>
      printerCapabilities.some((capability) => capability === value);
    const selected = requested.filter(isCapability);
    if (selected.length !== requested.length || (selected.length && scope !== "printer")) {
      throw new HttpError(
        400,
        "Printer capabilities require Printer scope and valid capability names.",
      );
    }
    return await searchService.searchPage(query, offset, limit, lat, lon, {
      printerOnly: scope === "printer",
      capabilities: selected,
    });
  }

  @Get("printer")
  public async printer(@Query() id: string): Promise<PrinterDetails> {
    const result = await searchService.printer(id);
    if (!result) throw new HttpError(404, "Printer not found.");
    return result;
  }

  @Get("nearby-rooms")
  public async nearbyRooms(@Query() lat: number, @Query() lon: number): Promise<Document[]> {
    const position = { latitude: lat, longitude: lon };
    if (!isValidSearchPosition(position)) {
      throw new HttpError(400, "Invalid coordinates.");
    }
    return await searchService.nearbyRooms(position);
  }
}
