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
      AUTH_CLIENT_ID: preserve(),
      AUTH_CLIENT_SECRET: preserve(),
      AUTH_ISSUER: preserve(),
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

  // 08:00 UTC is 03:00 or 04:00 in Pittsburgh, before the tables are truncated and refilled.
  const dataflow = service("@cmumaps/dataflow", {
    source: repo,
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "/apps/dataflow/Dockerfile",
    },
    deploy: {
      cronSchedule: "0 8 * * *",
      preDeployCommand: ["bun apps/dataflow/src/deserializer/populate.ts --require-refresh"],
      restartPolicyType: "NEVER",
      startCommand: "bun apps/dataflow/src/deserializer/populate.ts --require-refresh",
    },
    env: {
      AUTH_CLIENT_ID: "${{@cmumaps/server.AUTH_CLIENT_ID}}",
      AUTH_CLIENT_SECRET: "${{@cmumaps/server.AUTH_CLIENT_SECRET}}",
      AUTH_ISSUER: "${{@cmumaps/server.AUTH_ISSUER}}",
      SERVER_URL:
        "http://${{@cmumaps/server.RAILWAY_PRIVATE_DOMAIN}}:${{@cmumaps/server.SERVER_PORT}}",
      DATABASE_URL: "${{Postgres.DATABASE_URL}}",
      S3_ACCESS_KEY: preserve(),
      S3_BUCKET: preserve(),
      S3_ENDPOINT: preserve(),
      S3_SECRET_KEY: preserve(),
    },
  });

  const printer = service("@cmumaps/dataflow-printer", {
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
      S3_ACCESS_KEY: preserve(),
      S3_BUCKET: preserve(),
      S3_ENDPOINT: preserve(),
      S3_SECRET_KEY: preserve(),
    },
  });

  return project("CMU Maps", {
    resources: [Postgres, server, dataflow, printer, postgresVolume],
  });
});
