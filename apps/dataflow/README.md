# CMU Maps dataflow

Synchronizes the campus map from a configured S3 bucket or from local exports. The default
import preserves existing Buildings, Floors, Rooms, and Points of Interest (`Poi`), and updates
eateries from the dining snapshot.

## Map sync

Local imports do not request a cache refresh and can run without the server. Restart a
running local server after a successful sync to reload both caches.

```zsh
bun run --filter @cmumaps/dataflow populate
```

All S3 jobs require `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY`.
Set the bucket explicitly (for example, `cmumaps`). Prefer an `https://` endpoint URL.
A bare hostname also uses HTTPS. HTTP endpoints and credentials embedded in the URL
are rejected. The population script writes through the Drizzle client in `@cmumaps/db`,
which reads `DATABASE_URL`.

To load from the repo's `data/` submodule instead of S3 (no S3 credentials used):

```zsh
bun run --filter @cmumaps/dataflow populate:local
```

Both sources require `buildings.json`, `placements.json`, `rooms.json`, `outlines.json`,
`graph.json`, and a valid, nonempty `printers.json`. S3 also requires `eateries.json` and
`eatery-targets.json`. Local imports read both when `eateries.json` is present; older
submodule checkouts without it can still import the map.

Both room files are keyed by building, floor, then room name. `rooms.json` holds `aliases`,
`displayAlias`, `labelPosition`, and `type`; `outlines.json` holds `coordinates`. A room must appear
in both. `displayAlias` sets the map label and is also searchable. A room with a nonempty
`aliases` list must provide `displayAlias`. Graph nodes use `roomName` with their own building and
floor. UUID-based files are rejected. Apply database migrations before syncing.

After validating the files, the sync checks the proposed changes against the current database in
one transaction before writing:

- Every existing Building and Floor must appear. Additions and field updates are allowed, and
  Floor fields not supplied by the export, such as altitude, are preserved.
- Every existing Room must appear on its current Floor. New Rooms and metadata or geometry
  updates are allowed. Removing, renaming, or moving a Room requires a manual full rebuild.
- Aliases, Nodes, Edges, and Printers match the imported snapshot, including intentional
  removals. An Edge cannot reference a missing Node.
- `Poi` is untouched. When a dining snapshot is loaded, `Eatery` is replaced in the same
  transaction. Outdoor Eatery coordinates are independent of the graph.

A rejected import exits `1`, logs the reason, writes nothing, and does not refresh the caches.
Fix incomplete or invalid exports and rerun the sync. Use the manual rebuild only for a
reviewed replacement that intentionally drops or changes protected keys.

In Railway, `@cmumaps/deserializer` runs `populate:daily` at 06:00 UTC (1 a.m. EST,
2 a.m. EDT). It reads dining from S3 and never fetches CMU Dining directly.
After a successful database commit, the job requires a refresh of both server caches.

Production map imports follow two non-overlap guarantees:

- **Two regular syncs do not overlap.** The Railway `@cmumaps/deserializer` cron is the
  only regular sync against the production database. Do not launch a second sync separately.
- **A regular sync and a full rebuild do not overlap.** Use the same Railway deserializer
  service for the one-time rebuild. Wait for any active sync to finish before running the
  rebuild, and do not start a regular sync until the rebuild finishes.

These are operational guarantees, not database locks. Do not run imports or retries
concurrently against the same database.

## Manual full rebuild

The full rebuild is an explicit, destructive replacement of the map in one transaction.
It deletes and reinserts rows, so ordinary reads can still see the committed map during
the rebuild. It also clears `Poi` and `Eatery`, then restores `Eatery` from the dining snapshot
if present.
There is no POI import source. Save any POI data you need before rebuilding. The scheduled
command does not use this mode.

For a local rebuild from S3, use SecretSpec:

```zsh
bun run --filter @cmumaps/dataflow populate:full
```

To rebuild from the `data/` submodule without S3 credentials, run the CLI from the repository
root with the local database profile:

```zsh
secretspec run -P local -f packages/db/secretspec.toml -- bun apps/dataflow/src/deserializer/populate.ts --full-rebuild --local
```

### One-time rebuild on Railway

1. Review the commit and the complete S3 snapshot, including Printers. Verify the Railway
   project and environment, the migrated target database, the S3 bucket, and the private server
   URL. Confirm the replacement is intended, save any required data, and arrange the run so
   the regular deserializer will not write to PostgreSQL during the recovery.
2. Temporarily uncomment `preDeployCommand` for `@cmumaps/deserializer` in
   [`.railway/railway.ts`](../../.railway/railway.ts) and apply the config, or temporarily set
   the same pre-deploy command in the Railway service settings:

   ```sh
   bun apps/dataflow/src/deserializer/populate.ts --full-rebuild --require-refresh
   ```

   Leave the start command and cron schedule unchanged. Deploy the change (or use **Redeploy**
   on the latest deployment) so the pre-deploy step runs the rebuild.

3. Check the deployment logs for a successful database commit and cache refresh. If the commit
   succeeded but the refresh failed, [retry the cache endpoint](#cache-refresh-rollout-and-recovery)
   without running the rebuild again.

4. Remove the temporary pre-deploy command right away. If enabled in `.railway/railway.ts`,
   comment it out again and verify that the live service no longer has a pre-deploy command.
   Until it is removed, every deploy repeats the destructive rebuild.

## Printer snapshot

```zsh
bun run --filter @cmumaps/dataflow scrape:printers
```

This fetches the CMU printer table and replaces `printers.json` with minified JSON at the root
of the configured bucket. It reads the map exports in that bucket to resolve `buildingCode`, `floorLevel`, and
`roomName` before publishing. Every Printer must resolve to a mapped Room or Floor, and
Printers may not share a map target. `roomName: null` represents a Floor target.
It requires read access to the map exports and write access to the snapshot, and does not
connect to Postgres. The separate
`@cmumaps/printers` Railway service runs once per deployment. Changes to
`src/scrapers/printers/snapshot.ts`, `src/utils/s3.ts`, or `src/utils/slack.ts` trigger automatic GitHub deploys.

`support` is an array of `{ type: "text", value }` and `{ type: "link", label, href }` parts
produced at scrape time. Link protocols are limited to `https:`, `http:`, `mailto:`, and
`tel:`. Render those parts directly; do not treat them as HTML or Markdown.

The deserializer revalidates the snapshot against the imported map before writing. If a Room
is no longer mapped, its mapped Floor may be used as long as no other Printer targets that
Floor. A missing, empty, or invalid snapshot aborts the map import without writing.

Apply the `Printer` database migration before deploying the deserializer. Republish
the printer snapshot after this support-parts change (and any older snapshots that still
contain building-only destinations) before running the import.
The older Intersection Lounge entry is one example. Its replacement targets MMC Floor A,
the street level shown on the [CMU Housing plan](https://www.cmu.edu/housing/our-communities/residences/floor-plans/margaret-morrison-apartments/mma_101-105_street_level.pdf).

## Data snapshot

The `@cmumaps/snapshot` Railway job runs daily at 06:00 UTC, the same time as the
deserializer. It reads `buildings.json`, `placements.json`, `rooms.json`, `room-types.json`, `outlines.json`,
`graph.json`, `connections.json`, `printers.json`, `25live-rooms.json`, `eateries.json`,
`eatery-menus.json`, `eatery-targets.json`, `reservations.json`, `shuttles.json`, `stellic-courses.json`, and `tartanconnect-events.json` from the S3 bucket root and mirrors them into the root of the
`scottylabs-labrador/cmumaps-data` repository (the `data` submodule). It validates the
files before committing and writes them with two-space indentation and a trailing newline,
regardless of the input formatting. Fixed object fields follow their schema declaration order.
Dynamic keys and untyped objects are sorted so changes in key order alone do not produce
commits. Integer index keys retain JavaScript's numeric order, and array order and values
are unchanged. In `placements.json`, `rooms.json`, and `outlines.json`,
each building's floor keys instead follow `FLOOR_LEVEL_ORDER` in `@cmumaps/common`. If any
floor key is unlisted, the job reports the file, building, and floor and exits with
code 1 before committing anything. All listed files are required for the snapshot job. A
missing or invalid file aborts the sync before any commit. `25live-rooms.json` stores the
CMU Maps targets and extended 25Live room metadata keyed by 25Live space ID.
Upload minified JSON to the bucket (scraper jobs do this with the same schema-driven key ordering via `writeJsonVerified`); the snapshot job does not rewrite S3 objects.

The job shallow-clones the branch, writes the files, and when `git` sees any difference makes a
single commit (`chore: sync floorplan data YYYY-MM-DD`, with the changed files listed in the
body) and pushes it. When nothing differs it exits `0` without pushing. The push is not forced,
so a concurrent push fails the run instead of being overwritten. It uses the `git` binary
(installed in the Dockerfile) because the GitHub blob API rejects the roughly 56 MB exports as
too large. This repo's submodule pointer is not bumped automatically.

| Variable         | Default                            | Purpose                               |
| ---------------- | ---------------------------------- | ------------------------------------- |
| `GH_DATA_TOKEN`  | required                           | GitHub token with Contents read/write |
| `GH_DATA_REPO`   | `scottylabs-labrador/cmumaps-data` | Repository that stores the snapshot   |
| `GH_DATA_BRANCH` | `main`                             | Branch that receives the commit       |

The snapshot job uses the shared S3 settings above. The token must be allowed to push
directly to the branch. To run it locally with secrets from Bao:

```zsh
bun run --filter @cmumaps/dataflow snapshot:local
```

## Campus eateries

The `@cmumaps/eateries` Railway job scrapes CMU Dining at 05:00 UTC (midnight EST,
1 a.m. EDT), one hour before the deserializer. It uses the shared S3 settings to publish
minified `eateries.json` with the scrape timestamp and listings. It does not connect to
PostgreSQL or refresh caches. A failed scrape leaves the previous S3 object in place.

To publish manually to the configured bucket:

```zsh
bun run --filter @cmumaps/dataflow scrape:eateries
```

The deserializer reads `eatery-targets.json` alongside `eateries.json` from the S3 bucket
root. `populate:local` reads both files from the data submodule instead. Older local
snapshots without `eateries.json` can still load the map. The deserializer uses only menu
URLs from CMU Dining. `eatery-menus.json` is mirrored to GitHub but is not used for import.

CMU Dining does not publish Rooms, so a person picks each one. Entries use the building code,
floor, and room name. The floor is checked before storing the Room's `(buildingCode, roomName)`
target. When a new concept appears, find its Room in the floorplan and add an entry to the
JSON file. More than one concept can share a Room. An eatery
with no Room, such as a food truck, can instead store its configured latitude and longitude
directly, without requiring a nearby routing node.

The daily import uses the latest published dining snapshot, even if it was scraped on a
previous day. If the snapshot or target file is missing or invalid, the job exits before
writing to PostgreSQL. If some listings cannot be mapped, the importer commits the valid
rows, refreshes both caches, reports the omissions, and exits `1`. If none can be mapped,
it aborts without writing.

For rollout, switch the Eatery deployment to the S3 publisher first and make sure no run
of the old database writer is active. Publish an initial snapshot before running the new
deserializer or GitHub snapshot job. To trigger the publisher manually from a linked project,
use `railway cron run --service @cmumaps/eateries --environment <environment>` and confirm its
success before triggering `@cmumaps/deserializer`.

Eatery schedules store opening intervals and all Pittsburgh calendar dates published by CMU
Dining, including dates marked `CLOSED`. An unlisted date is not evidence of closure. Rows
written before the schedule migration have no published dates until the next scrape.

Railway deployments do not apply database migrations automatically. Apply pending migrations
against the target database before running a server or job that needs them. The server image
includes the migration files and supports `bunx drizzle-kit migrate --config=/app/apps/server/drizzle.config.ts`
with the target `DATABASE_URL`.

## Campus shuttles

The `@cmumaps/shuttles` Railway job downloads the TripShot static GTFS feed daily at
05:00 UTC (midnight EST, 1 a.m. EDT). It validates the feed before writing minified
`shuttles.json` to the configured S3 bucket root, then reads the object back to verify it.
A download or validation failure leaves the previous snapshot untouched. The job does not
connect to PostgreSQL or fetch the realtime feed.

To publish manually to the bucket configured in the local SecretSpec profile:

```zsh
bun run --filter @cmumaps/dataflow scrape:shuttles
```

Confirm the first successful upload before making the object required by the daily mirror.

## Stellic courses

The on-demand Stellic scraper reads the target term's Pittsburgh courses from Stellic
(`/planner/searchcourses/` for discovery and `/planner/getcoursesections/` for lectures,
recitations, timings, rooms, and instructors), strips per-student registration and
eligibility fields, validates the payload keyed by course code, and writes minified
`stellic-courses.json` to the S3 bucket root with read-back verification. It does not run
in the daily `personal` cron.

```zsh
bun run --filter @cmumaps/dataflow scrape:stellic
```

By default it reuses the shared CMU Playwright login (`PROFILE_DIR` defaults to
`.cmumaps/personal-profile` locally). Set `ANDREW_ID` and `ANDREW_PASSWORD` for headless
sign-in, or omit them (or pass `--headed`) to sign in interactively in Chromium. Once
cookies are extracted, Chromium closes and Bun fetches the course sections in paced batches
(`--concurrency 4`, `--batch-size 250`, `--batch-pause-ms 90000`, about 30 minutes for a
full Pittsburgh term) with a shared HTTP 429 cooldown.

Useful options:

- `--semester <1|2|3|fall|spring|summer>` and `--year <YYYY>` override Stellic's current term.
- `--campus <id|all>` overrides the default Pittsburgh campus (`1`).
- `--out <path>` writes minified JSON locally instead of uploading to S3.
- `--limit <n>` restricts the run to the first `n` courses (requires `--out`).
- `--cookie-file <path>` authenticates from a private local Cookie header file instead of launching Chromium. Keep cookie files outside Git.

To run it on Railway as an on-demand service (`@cmumaps/stellic`, no cron schedule or
persistent volume), see [src/scrapers/personal/README.md](src/scrapers/personal/README.md)
and run `bun run --filter @cmumaps/dataflow deploy:stellic`.

## Cache refresh rollout and recovery

Verify the server's private URL from the deserializer, including with the server asleep.
The deserializer requires a successful post-commit refresh. Each endpoint refreshes one server
process; revisit how refreshes reach every process before adding replicas.

If dataflow logs `Postgres committed, but server cache refresh failed`, the database update
already committed. After restoring connectivity or fixing authentication, send the appropriate
`POST` with `Authorization: Bearer <token>` using a Keycloak admin or existing service account
access token:

- `POST /admin/caches/rebuild` refreshes the map cache.
- `POST /admin/caches/eateries/rebuild` refreshes the Eatery cache.

For a map sync or full rebuild, retry the endpoints identified in the failure log, or both
if the log does not identify which failed. HTTP `204` confirms each refresh. No database
write needs to be repeated.

## Railway failure alerts

Set the shared Railway variable `SLACK_DATAFLOW_WEBHOOK_URL` in the main CMU Maps
environment to an incoming webhook for the existing anonymous-report Slack channel.
The map sync, Eatery job, manual rebuild, snapshot cron, and printer deployment each
attempt one Slack alert when a Railway run reports a failure. The separate
[25Live project](src/scrapers/personal/README.md#schedule-and-railway) needs its own webhook for that
channel. The alert includes the job, exit status, Railway deployment ID when available,
and a shortened error message with URLs and known credentials redacted. It does not
include the stack trace or full job logs.

Slack delivery is best effort and does not change the job's exit status. Local commands
do not send alerts. Build failures, forced termination, and errors that cannot reach
the job's failure handler are not covered. The deserializer can exit nonzero after committing valid rows, so check the
Railway logs before deciding how to recover.
