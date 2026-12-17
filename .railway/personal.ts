import { defineRailway, github, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const profile = volume("25live-profile", { region: "ams", sizeMB: 500 });
  const scraper = service("@cmumaps/25live", {
    source: github("scottylabs-labrador/cmumaps-mobile", { branch: "main", checkSuites: false }),
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/src/scrapers/25live/Dockerfile",
      watchPatterns: [
        "/apps/dataflow/src/scrapers/25live/**",
        "/.railway/personal.ts",
        "/apps/*/package.json",
        "/packages/*/package.json",
        "/package.json",
        "/bun.lock",
        "/patches/**",
      ],
    },
    deploy: {
      requiredMountPath: "/profile",
      restartPolicyType: "NEVER",
    },
    replicas: 1,
    volumeMounts: { "/profile": profile },
    env: {
      ANDREW_ID: preserve(),
      ANDREW_PASSWORD: preserve(),
      S3_ACCESS_KEY: preserve(),
      S3_BUCKET: preserve(),
      S3_ENDPOINT: preserve(),
      S3_SECRET_KEY: preserve(),
    },
  });
  return project("CMU Maps 25Live", { resources: [scraper, profile] });
});
