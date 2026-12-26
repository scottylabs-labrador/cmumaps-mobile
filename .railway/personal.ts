import { defineRailway, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const scraperEnv = {
    ANDREW_ID: "${{shared.ANDREW_ID}}",
    ANDREW_PASSWORD: "${{shared.ANDREW_PASSWORD}}",
    S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
    S3_BUCKET: "${{shared.S3_BUCKET}}",
    S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
    S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
    SLACK_DATAFLOW_WEBHOOK_URL: "${{shared.SLACK_DATAFLOW_WEBHOOK_URL}}",
  };

  const profile = volume("profile", { region: "ams", sizeMB: 500 });
  const scraper = service("@cmumaps/personal", {
    // Manual uploads only. Do not connect this service to a GitHub repository.
    // This prevents a malicious code change from stealing the service's secrets.
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/src/scrapers/personal/Dockerfile",
    },
    deploy: {
      // Daily at 05:00 UTC (midnight EST, 1:00 a.m. EDT), one hour before the deserializer.
      // Runs 25Live and TartanConnect in one browser session, so one Duo approval covers both.
      // After a manual upload, trigger a cron run to use the mounted Chromium profile.
      cronSchedule: "0 5 * * *",
      requiredMountPath: "/profile",
      restartPolicyType: "NEVER",
      startCommand:
        "sh -c 'umask 077; PROFILE_DIR=/profile/chromium exec bun apps/dataflow/src/scrapers/personal/snapshot.ts'",
    },
    replicas: 1,
    volumeMounts: { "/profile": profile },
    env: { ...scraperEnv },
  });

  const stellic = service("@cmumaps/stellic", {
    // Manual uploads only. Runs once on deploy or Redeploy without a persistent volume.
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/src/scrapers/stellic/Dockerfile",
    },
    deploy: {
      restartPolicyType: "NEVER",
      startCommand:
        "sh -c 'umask 077; PROFILE_DIR=/tmp/chromium exec bun apps/dataflow/src/scrapers/stellic/snapshot.ts'",
    },
    replicas: 1,
    env: { ...scraperEnv },
  });

  return project("CMU Maps (25 Live)", {
    resources: [scraper, stellic, profile],
  });
});
