import { deployRailwayService } from "../../utils/railwayDeploy.ts";

await deployRailwayService({
  service: "@cmumaps/stellic",
  dockerfile: "apps/dataflow/src/scrapers/stellic/Dockerfile",
  triggerCron: false,
});
