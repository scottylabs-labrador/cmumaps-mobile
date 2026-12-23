import { defineRailway, github, postgres, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const repo = github("scottylabs-labrador/cmumaps-mobile", {
    branch: "main",
    checkSuites: false,
  });

  const db = postgres("@cmumaps/db");
  db.networking = { privateNetworkEndpoint: "postgres" };
  const postgresVolume = volume("volume", { region: "us-east4-eqdc4a", sizeMB: 50000 });

  const server = service("@cmumaps/server", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/server/Dockerfile",
      watchPatterns: [
        "/apps/server/**",
        "/packages/common/**",
        "/packages/db/**",
        "/packages/openapi-codegen/**",
      ],
    },
    deploy: {
      sleepApplication: true,
    },
    networking: { privateNetworkEndpoint: "cmumaps" },
    env: {
      AUTH_CLIENT_ID: "${{shared.AUTH_CLIENT_ID}}",
      AUTH_CLIENT_SECRET: "${{shared.AUTH_CLIENT_SECRET}}",
      AUTH_ISSUER: "${{shared.AUTH_ISSUER}}",
      AUTH_JWKS_URI: preserve(),
      BETTER_AUTH_SECRET: preserve(),
      DATABASE_URL: "${{@cmumaps/db.DATABASE_URL}}",
      NODE_ENV: "production",
      PASSWORD_SIGN_IN: preserve(),
      SERVER_PORT: "80",
      SERVER_URL: preserve(),
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
      SLACK_REPORT_WEBHOOK_URL: preserve(),
    },
  });

  const media = service("@cmumaps/media", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/media/Dockerfile",
      watchPatterns: ["/.dockerignore", "/apps/media/**"],
    },
    deploy: { healthcheckPath: "/health" },
    env: { PORT: "8080" },
  });

  // Publish scraped data at 05:00 UTC before the daily import and mirror.
  const dailyScrapeCron = "0 5 * * *";

  const eateries = service("@cmumaps/eateries", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
      watchPatterns: [
        "/.dockerignore",
        "/package.json",
        "/patches/**",
        "/apps/dataflow/Dockerfile",
        "/apps/dataflow/package.json",
        "/apps/dataflow/src/utils/slack.ts",
        "/apps/dataflow/src/utils/s3.ts",
        "/packages/common/src/s3.ts",
        "/apps/dataflow/src/schemas/eateries.ts",
        "/packages/common/package.json",
        "/packages/db/package.json",
        "/apps/dataflow/src/scrapers/eateries/**",
      ],
    },
    deploy: {
      cronSchedule: dailyScrapeCron,
      restartPolicyType: "NEVER",
      startCommand: "bun apps/dataflow/src/scrapers/eateries/snapshot.ts",
    },
    env: {
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
      SLACK_DATAFLOW_WEBHOOK_URL: "${{shared.SLACK_DATAFLOW_WEBHOOK_URL}}",
    },
  });

  const shuttles = service("@cmumaps/shuttles", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
      watchPatterns: [
        "/.dockerignore",
        "/package.json",
        "/bun.lock",
        "/patches/**",
        "/apps/dataflow/Dockerfile",
        "/apps/dataflow/package.json",
        "/apps/dataflow/src/utils/slack.ts",
        "/apps/dataflow/src/utils/s3.ts",
        "/packages/common/src/s3.ts",
        "/packages/common/src/shuttleStaticSchema.ts",
        "/apps/dataflow/src/schemas/shuttles.ts",
        "/apps/dataflow/src/scrapers/shuttles/**",
        "/packages/common/package.json",
        "/packages/db/package.json",
      ],
    },
    deploy: {
      cronSchedule: dailyScrapeCron,
      restartPolicyType: "NEVER",
      startCommand: "bun apps/dataflow/src/scrapers/shuttles/snapshot.ts",
    },
    env: {
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
      SLACK_DATAFLOW_WEBHOOK_URL: "${{shared.SLACK_DATAFLOW_WEBHOOK_URL}}",
    },
  });

  const printer = service("@cmumaps/printers", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
      watchPatterns: [
        "/.dockerignore",
        "/package.json",
        "/patches/**",
        "/apps/dataflow/Dockerfile",
        "/apps/dataflow/package.json",
        "/apps/dataflow/src/utils/slack.ts",
        "/apps/dataflow/src/utils/s3.ts",
        "/packages/common/src/s3.ts",
        "/apps/dataflow/src/scrapers/printers/snapshot.ts",
        "/packages/common/package.json",
        "/packages/db/package.json",
      ],
    },
    deploy: {
      restartPolicyType: "NEVER",
      startCommand: "bun apps/dataflow/src/scrapers/printers/snapshot.ts",
    },
    env: {
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
      SLACK_DATAFLOW_WEBHOOK_URL: "${{shared.SLACK_DATAFLOW_WEBHOOK_URL}}",
    },
  });

  // Daily at 06:00 UTC (1:00 a.m. EST, 2:00 a.m. EDT).
  const dailyDataSyncCron = "0 6 * * *";

  const deserializer = service("@cmumaps/deserializer", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
      watchPatterns: [
        "/.dockerignore",
        "/package.json",
        "/patches/**",
        "/apps/dataflow/Dockerfile",
        "/apps/dataflow/package.json",
        "/apps/dataflow/src/utils/refresh.ts",
        "/apps/dataflow/src/utils/slack.ts",
        "/packages/common/package.json",
        "/packages/db/package.json",
        "/packages/db/src/**",
        "/packages/db/drizzle/**",
        "/apps/dataflow/src/deserializer/**",
        "/apps/dataflow/src/scrapers/eateries/targets.ts",
        "/apps/dataflow/src/schemas/eateries.ts",
        "/apps/dataflow/src/schemas/floorplans.ts",
        "/apps/dataflow/src/schemas/map.ts",
        "/apps/dataflow/src/schemas/printers.ts",
        "/apps/dataflow/src/utils/s3.ts",
        "/packages/common/src/s3.ts",
      ],
    },
    deploy: {
      cronSchedule: dailyDataSyncCron,
      restartPolicyType: "NEVER",
      startCommand: "bun run --cwd apps/dataflow populate:daily",
      // One-time rebuild: follow apps/dataflow/README.md, then comment this out again.
      // preDeployCommand: ["bun apps/dataflow/src/deserializer/populate.ts --full-rebuild --require-refresh"],
    },
    env: {
      AUTH_CLIENT_ID: "${{shared.AUTH_CLIENT_ID}}",
      AUTH_CLIENT_SECRET: "${{shared.AUTH_CLIENT_SECRET}}",
      AUTH_ISSUER: "${{shared.AUTH_ISSUER}}",
      SERVER_URL:
        "http://${{@cmumaps/server.RAILWAY_PRIVATE_DOMAIN}}:${{@cmumaps/server.SERVER_PORT}}",
      DATABASE_URL: "${{@cmumaps/db.DATABASE_URL}}",
      SLACK_DATAFLOW_WEBHOOK_URL: "${{shared.SLACK_DATAFLOW_WEBHOOK_URL}}",
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
    },
  });

  // Mirrors the bucket's data files into the cmumaps-data repository at the same time
  // as the populate job. It is separate so neither job can block the other.
  const snapshot = service("@cmumaps/snapshot", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
      watchPatterns: [
        "/.dockerignore",
        "/package.json",
        "/patches/**",
        "/apps/dataflow/Dockerfile",
        "/apps/dataflow/package.json",
        "/apps/dataflow/src/utils/slack.ts",
        "/apps/dataflow/src/utils/s3.ts",
        "/packages/common/src/s3.ts",
        "/packages/common/src/shuttleStaticSchema.ts",
        "/apps/dataflow/src/snapshot/**",
        "/apps/dataflow/src/schemas/**",
        "/packages/common/package.json",
        "/packages/common/src/utils/floorCodeUtils.ts",
        "/packages/db/package.json",
      ],
    },
    deploy: {
      cronSchedule: dailyDataSyncCron,
      restartPolicyType: "NEVER",
      startCommand: "bun apps/dataflow/src/snapshot/snapshot.ts",
    },
    env: {
      GH_DATA_TOKEN: preserve(),
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
      SLACK_DATAFLOW_WEBHOOK_URL: "${{shared.SLACK_DATAFLOW_WEBHOOK_URL}}",
    },
  });

  return project("CMU Maps", {
    resources: [
      db,
      server,
      media,
      eateries,
      shuttles,
      printer,
      deserializer,
      snapshot,
      postgresVolume,
    ],
  });
});
