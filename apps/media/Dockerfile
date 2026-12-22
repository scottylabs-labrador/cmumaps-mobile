FROM oven/bun:1.3.5 AS build
WORKDIR /build
COPY apps/media/generate.ts .
COPY apps/mobile/assets/location_images/building_room_images/ /photos/
RUN bun generate.ts /photos /site

FROM caddy:2-alpine
COPY apps/media/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /site/ /srv/
