import { defineRailway, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const profile = volume("25live-profile", { region: "ams", sizeMB: 500 });
  const scraper = service("@cmumaps/25live", {
    // Manual uploads only. Do not connect this service to a GitHub repository.
    // This prevents a malicious code change from stealing the service's secrets.
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/src/scrapers/25live/Dockerfile",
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
      SLACK_DATAFLOW_WEBHOOK_URL: preserve(),
    },
  });
  return project("CMU Maps 25Live", { resources: [scraper, profile] });
});
