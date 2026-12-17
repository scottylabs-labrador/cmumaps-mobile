FROM node:24-trixie-slim AS node
FROM oven/bun:1.3.5

WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright

COPY . .
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN bun install --frozen-lockfile --ignore-scripts --production --filter @cmumaps/dataflow \
    && node apps/dataflow/node_modules/playwright/cli.js install --with-deps --no-shell chromium \
    && apt-get update \
    && apt-get install -y --no-install-recommends util-linux \
    && rm -rf /var/lib/apt/lists/*

CMD ["sh", "apps/dataflow/src/scrapers/25live/railway-start.sh"]
