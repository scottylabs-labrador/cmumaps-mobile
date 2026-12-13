import { Get, Query, Route, Security } from "tsoa";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { HttpError } from "../middleware/errorHandler.ts";
import { searchService } from "../services/searchService.ts";
import { isValidSearchPosition } from "../utils/search/rank.ts";
import type { Document } from "../utils/search/types.ts";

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

  @Get("nearby-rooms")
  public async nearbyRooms(@Query() lat: number, @Query() lon: number): Promise<Document[]> {
    const position = { latitude: lat, longitude: lon };
    if (!isValidSearchPosition(position)) {
      throw new HttpError(400, "Invalid coordinates.");
    }
    return await searchService.nearbyRooms(position);
  }
}
