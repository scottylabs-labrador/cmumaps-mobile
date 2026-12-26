import { deployRailwayService } from "../../utils/railwayDeploy.ts";

await deployRailwayService({
  service: "@cmumaps/personal",
  dockerfile: "apps/dataflow/src/scrapers/personal/Dockerfile",
  triggerCron: true,
});
