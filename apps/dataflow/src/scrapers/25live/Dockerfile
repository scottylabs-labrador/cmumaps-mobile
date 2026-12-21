FROM node:24-trixie-slim AS node
FROM oven/bun:1.3.5

WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright

COPY . .
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN bun install --frozen-lockfile --ignore-scripts --production --filter @cmumaps/dataflow \
    && node apps/dataflow/node_modules/playwright/cli.js install --with-deps --no-shell chromium

CMD set -eu; \
    umask 077; \
    export PROFILE_DIR=/profile/chromium; \
    exec bun apps/dataflow/src/scrapers/25live/roomspecs.ts --s3
