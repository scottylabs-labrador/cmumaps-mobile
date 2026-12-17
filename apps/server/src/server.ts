import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { db } from "@cmumaps/db/client";
import { toNodeHandler } from "better-auth/node";
import { YAML } from "bun";
import type { ErrorRequestHandler } from "express";
import express from "express";
import swaggerUi, { type JsonObject } from "swagger-ui-express";
import { RegisterRoutes } from "../build/routes.ts";
import { env } from "./env.ts";
import { auth, ensureAppReviewUser } from "./lib/auth.ts";
import { errorHandler } from "./middleware/errorHandler.ts";
import { notFoundHandler } from "./middleware/notFoundHandler.ts";
import { eateryCache } from "./services/eateryCache.ts";
import { mapCache } from "./services/mapCache.ts";

const app = express();
app.use(express.json({ limit: "1mb" }));

// Setup Authentication: https://www.better-auth.com/docs/integrations/express
app.all("/api/auth/*splat", toNodeHandler(auth));

// Swagger and OpenAPI JSON
const swaggerYaml = fs.readFileSync("./build/swagger.yaml", "utf8");
const swaggerJson = YAML.parse(swaggerYaml) as JsonObject;
app.use(
  "/swagger",
  express.static(path.join(import.meta.dirname, "../node_modules/swagger-ui-dist"), {
    index: false,
  }),
  swaggerUi.serve,
  swaggerUi.setup(swaggerJson),
);
app.get("/openapi.json", (_req, res) => {
  res.status(200).send(swaggerJson);
});

// Routes
RegisterRoutes(app);
app.get("/", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

// Error Handling and Not Found Handlers
app.use(errorHandler as ErrorRequestHandler);
app.use(notFoundHandler);

const port = env.SERVER_PORT;
await ensureAppReviewUser();
void mapCache
  .get()
  .catch((error) => console.error("Failed to build map caches on startup:", error));
void eateryCache
  .get()
  .catch((error) => console.error("Failed to build eatery cache on startup:", error));
app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});

process.on("SIGINT", async () => {
  await db.$client.end();
  process.exit();
});
