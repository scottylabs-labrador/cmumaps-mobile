import { Post, Route, Security, SuccessResponse } from "tsoa";
import { ADMIN_SCOPE, BEARER_AUTH } from "../lib/authentication.ts";
import { InternalServerError } from "../middleware/errorHandler.ts";
import { eateryCache } from "../services/eateryCache.ts";
import { mapCache } from "../services/mapCache.ts";

@Route("admin/caches")
export class AdminCacheController {
  @Post("rebuild")
  @Security(BEARER_AUTH, [ADMIN_SCOPE])
  @SuccessResponse("204", "Caches rebuilt")
  public async rebuild(): Promise<void> {
    try {
      await mapCache.refresh();
    } catch (error) {
      console.error("Failed to rebuild map caches:", error);
      throw new InternalServerError("Map cache rebuild failed");
    }
  }

  @Post("eateries/rebuild")
  @Security(BEARER_AUTH, [ADMIN_SCOPE])
  @SuccessResponse("204", "Eatery cache rebuilt")
  public async rebuildEateries(): Promise<void> {
    try {
      await eateryCache.refresh();
    } catch (error) {
      console.error("Failed to rebuild eatery cache:", error);
      throw new InternalServerError("Eatery cache rebuild failed");
    }
  }
}
