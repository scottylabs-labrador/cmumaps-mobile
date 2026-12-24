# CMU Maps Server

## Overview

The CMU Maps server is a RESTful API that provides data for the CMU Maps applications.

## Shuttle API

All Shuttle endpoints require a signed-in session or a valid bearer token.

- `GET /shuttle/network`: route names and colors, stops and descriptions, shapes, and static service data.
- `GET /shuttle/routes/{routeId}/week?weekStart=YYYY-MM-DD`: seven days of Pittsburgh service, including dated exceptions, frequency windows, and fixed departures. Omit `weekStart` for the current week. Supply a Monday to request another week.
- `GET /shuttle/live`: vehicle positions with `updatedAt` and `lastKnown`, plus fresh per-trip stop updates. A fresh feed can contain no vehicles; `stale` means a retained feed has aged out, while `unavailable` means there is no retained feed.
- `GET /shuttle/stops/{stopId}/upcoming?routeIds=…`: up to 40 visits during the next 24 hours, using realtime when available and the static schedule when exact times are known. Route IDs are comma-separated. Omit them to include all routes.

Weekly times are seconds from the GTFS service day start and can exceed 24 hours. Realtime and upcoming-visit timestamps are Unix milliseconds. Compare `networkVersion` with the static network's `version` when combining responses.

The server lazily loads `shuttles.json` from the map S3 bucket and checks for updates every 15 minutes while in use. Set `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` to enable Shuttle data. If the first snapshot cannot be loaded, Shuttle requests return `503` without affecting other endpoints.

TripShot realtime refreshes are shared across callers and limited to one every 15 seconds per server process. The latest accepted fresh full feed replaces the previous one, including when it contains no vehicles. A vehicle is marked `lastKnown` if its report is more than 90 seconds old or the retained feed is stale. These positions remain available without an age limit until a fresh full feed replaces them or the server restarts. Stale feeds and stale trip updates never supply live stop predictions.
