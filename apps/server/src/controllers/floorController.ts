import { Get, Path, Route, Security } from "tsoa";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { floorService } from "../services/floorService.ts";

@Security(OIDC_AUTH, [])
@Security(BEARER_AUTH, [])
@Route("floors")
export class FloorController {
  @Get("/:floorCode/floorplan")
  public async getFloorplan(@Path() floorCode: string) {
    return await floorService.getFloorplan(floorCode);
  }

  @Get("/:floorCode/pois")
  public async getFloorPois(@Path() floorCode: string) {
    return await floorService.getFloorPois(floorCode);
  }
}
