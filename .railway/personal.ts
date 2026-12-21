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

  const roomspecsProfile = volume("25live-roomspecs-profile", { region: "ams", sizeMB: 500 });
  const roomspecs = service("@cmumaps/25live-roomspecs", {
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
    volumeMounts: { "/profile": roomspecsProfile },
    env: { ...scraperEnv },
  });

  const reservationsProfile = volume("25live-reservations-profile", { region: "ams", sizeMB: 500 });
  const reservations = service("@cmumaps/25live-reservations", {
    // Manual uploads only, like the inventory scraper.
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/src/scrapers/25live/Dockerfile",
    },
    deploy: {
      // Daily at 07:00 UTC (2:00 a.m. EST, 3:00 a.m. EDT), one hour before the deserializer.
      // After a manual upload, trigger a cron run to use the mounted Chromium profile.
      cronSchedule: "0 7 * * *",
      requiredMountPath: "/profile",
      restartPolicyType: "NEVER",
      startCommand:
        "sh -c 'umask 077; PROFILE_DIR=/profile/chromium exec bun apps/dataflow/src/scrapers/25live/reservations.ts'",
    },
    replicas: 1,
    volumeMounts: { "/profile": reservationsProfile },
    env: { ...scraperEnv },
  });
  return project("CMU Maps 25Live", {
    resources: [roomspecs, roomspecsProfile, reservations, reservationsProfile],
  });
});
