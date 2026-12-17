FROM oven/bun:latest
WORKDIR /app

# The data snapshot job clones and pushes the cmumaps-data repository.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# The root prepare script installs git hooks, and the image has no git checkout.
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts

CMD ["bun", "apps/dataflow/src/deserializer/populate.ts"]
