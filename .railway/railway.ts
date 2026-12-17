import { defineRailway, github, postgres, preserve, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const repo = github("scottylabs-labrador/cmumaps-mobile", {
    branch: "main",
    checkSuites: false,
  });

  const Postgres = postgres("Postgres");
  Postgres.networking = { privateNetworkEndpoint: "postgres" };
  const postgresVolume = volume("volume", { region: "us-east4-eqdc4a", sizeMB: 50000 });

  const server = service("@cmumaps/server", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/server/Dockerfile",
      watchPatterns: ["/apps/server/**", "/packages/common/**", "/packages/db/**"],
    },
    deploy: {
      preDeployCommand: ["bunx drizzle-kit migrate --config=/app/apps/server/drizzle.config.ts"],
      sleepApplication: true,
    },
    networking: { privateNetworkEndpoint: "cmumaps" },
    env: {
      AUTH_CLIENT_ID: "${{shared.AUTH_CLIENT_ID}}",
      AUTH_CLIENT_SECRET: "${{shared.AUTH_CLIENT_SECRET}}",
      AUTH_ISSUER: "${{shared.AUTH_ISSUER}}",
      AUTH_JWKS_URI: preserve(),
      BETTER_AUTH_SECRET: preserve(),
      DATABASE_URL: "${{Postgres.DATABASE_URL}}",
      NODE_ENV: "production",
      PASSWORD_SIGN_IN: preserve(),
      SERVER_PORT: "80",
      SERVER_URL: preserve(),
      SLACK_REPORT_WEBHOOK_URL: preserve(),
    },
  });

  // Refill the map, rebuild the server caches, then scrape the eateries. The eatery step runs last
  // because the refill truncates the Eatery table along with the Rooms it points at.
  const populate = "bun run --cwd apps/dataflow populate:daily";
  // Pre-deploy runs on watched pushes. Cron runs the start command at 08:00 UTC, which is 03:00
  // or 04:00 in Pittsburgh.
  const deserializer = service("@cmumaps/deserializer", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
      watchPatterns: ["/apps/dataflow/**", "/packages/db/**"],
    },
    deploy: {
      cronSchedule: "0 8 * * *",
      preDeployCommand: [populate],
      restartPolicyType: "NEVER",
      startCommand: populate,
    },
    env: {
      AUTH_CLIENT_ID: "${{shared.AUTH_CLIENT_ID}}",
      AUTH_CLIENT_SECRET: "${{shared.AUTH_CLIENT_SECRET}}",
      AUTH_ISSUER: "${{shared.AUTH_ISSUER}}",
      SERVER_URL:
        "http://${{@cmumaps/server.RAILWAY_PRIVATE_DOMAIN}}:${{@cmumaps/server.SERVER_PORT}}",
      DATABASE_URL: "${{Postgres.DATABASE_URL}}",
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
    },
  });

  const printer = service("@cmumaps/printers", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
      watchPatterns: ["/apps/dataflow/src/scrapers/printers/printer.ts"],
    },
    deploy: {
      restartPolicyType: "NEVER",
      startCommand: "bun apps/dataflow/src/scrapers/printers/printer.ts",
    },
    env: {
      S3_ACCESS_KEY: "${{shared.S3_ACCESS_KEY}}",
      S3_BUCKET: "${{shared.S3_BUCKET}}",
      S3_ENDPOINT: "${{shared.S3_ENDPOINT}}",
      S3_SECRET_KEY: "${{shared.S3_SECRET_KEY}}",
    },
  });

  return project("CMU Maps", {
    resources: [Postgres, server, deserializer, printer, postgresVolume],
  });
});
