# CMU Maps dataflow

Synchronizes the campus map from a configured S3 bucket or from local exports. The default
import preserves existing Buildings, Floors, Rooms, Points of Interest (`Poi`), and Eatery content.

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
`graph.json`, and a valid, nonempty `printers.json`.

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
- `Poi` and `Eatery` are untouched. Outdoor Eatery coordinates are independent of the graph.

A rejected import exits `1`, logs the reason, writes nothing, and does not refresh the caches.
Fix incomplete or invalid exports and rerun the sync. Use the manual rebuild only for a
reviewed replacement that intentionally drops or changes protected keys.

In Railway, `@cmumaps/deserializer` runs the map-only `populate:daily` script at 05:00 UTC,
or on demand via **Run now**. It never fetches CMU Dining.
After a successful database commit, the job requires a refresh of both server caches.

## Manual full rebuild

The full rebuild is an explicit, destructive replacement of the map in one transaction. It
also clears `Poi` and `Eatery`; there is no POI import source, and the rebuild does not scrape
Dining. Save any POI data you need before rebuilding. The scheduled command does not use
this mode.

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
   the regular map and Eatery jobs will not write during the recovery.
2. In the `@cmumaps/deserializer` service settings, temporarily set the pre-deploy command to:

   ```sh
   bun apps/dataflow/src/deserializer/populate.ts --full-rebuild --require-refresh
   ```

   Leave the start command and cron schedule unchanged. Deploy the change (or use **Redeploy**
   on the latest deployment) so the pre-deploy step runs the rebuild.

3. Check the deployment logs for a successful database commit and cache refresh. If the commit
   succeeded but the refresh failed, [retry the cache endpoint](#cache-refresh-rollout-and-recovery)
   without running the rebuild again.

4. Remove the temporary pre-deploy command right away to match `.railway/railway.ts`.
   Until it is removed, every deploy repeats the destructive rebuild.

5. Once the map is ready, use **Run now** on `@cmumaps/eateries` in the same environment.
   Check its logs for the scrape and Eatery cache refresh.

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
`src/scrapers/printers/printer.ts`, `src/utils/s3.ts`, or `src/utils/slack.ts` trigger automatic GitHub deploys.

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

The `@cmumaps/snapshot` Railway job runs daily at 05:00 UTC, the same time as the
deserializer. It reads `buildings.json`, `placements.json`, `rooms.json`, `outlines.json`,
`graph.json`, `printers.json`, `25live-rooms.json`, `eateries.json`, `eatery-menus.json`,
and `eatery-targets.json` from the S3 bucket root and mirrors them into the root of the
`scottylabs-labrador/cmumaps-data` repository (the `data` submodule). It validates the
files before committing and writes them with two-space indentation and a trailing newline,
regardless of the input formatting. Fixed object fields follow their schema declaration order.
Dynamic keys and untyped objects are sorted so changes in key order alone do not produce
commits. Integer index keys retain JavaScript's numeric order, and array order and values
are unchanged. In `placements.json`, `rooms.json`, and `outlines.json`,
each building's floor keys instead follow `FLOOR_LEVEL_ORDER` in `@cmumaps/common`. If any
floor key is unlisted, the job reports the file, building, and floor and exits with
code 1 before committing anything. All ten files are required for the snapshot job. A
missing or invalid file aborts the sync before any commit. `25live-rooms.json` stores the
CMU Maps targets and extended 25Live room metadata keyed by 25Live space ID.
Upload minified JSON to the bucket; the snapshot job does not rewrite S3 objects.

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

The `@cmumaps/eateries` Railway job scrapes CMU Dining directly into PostgreSQL at 05:00 UTC,
or on demand via **Run now**. It uses the private server URL and reads `eatery-targets.json`
from the S3 bucket root. It runs independently of the map job, with no dependency on which
cron runs first. The job does not store scraped listings in S3. Update the bucket's
`eateries.json` and `eatery-menus.json` separately when refreshing the published dining
snapshot.

To refresh just the eateries against a migrated, populated local database, run:

```zsh
bun run --filter @cmumaps/dataflow populate:eateries
```

Local runs use the same `eatery-targets.json` object at the S3 bucket root as Railway.
The local command loads the database URL and S3 settings through SecretSpec. Append
`--dry-run` to print the proposed rows and omissions as JSON without changing the database;
S3 access is still required. Keep the bucket object in sync with `data/eatery-targets.json`
in the data submodule. A missing or invalid target file stops either run before it modifies
the database.

CMU Dining does not publish Rooms, so a person picks each one. Entries use the building code,
floor, and room name. The floor is checked before storing the Room's `(buildingCode, roomName)`
target. When a new concept appears, find its Room in the floorplan and add an entry to the
JSON file. More than one concept can share a Room. An eatery
with no Room, such as a food truck, can instead store its configured latitude and longitude
directly, without requiring a nearby routing node.

A complete scrape replaces the Eatery table in one transaction. If a mapping is missing or its
Room no longer exists, the job **commits the valid rows**, reports each omitted concept, and
exits `1`. Fix the mappings and rerun the Eatery command. An empty or unreadable scrape exits
`1`, leaves previous rows intact, and attempts a Slack alert in Railway.

The Railway Eatery job requires a refresh of only the Eatery search cache
(`POST /admin/caches/eateries/rebuild`) after its write commits, including when some concepts
were omitted. Map imports refresh both caches because Eatery search uses Room label
coordinates, which can change without any Eatery row being updated. Local `populate:eateries`
runs do not refresh the cache, so restart the local server afterward.

Eatery schedules store opening intervals and all Pittsburgh calendar dates published by CMU
Dining, including dates marked `CLOSED`. An unlisted date is not evidence of closure. Rows
written before the schedule migration have no published dates until the next scrape.

Railway deployments do not apply database migrations automatically. Apply pending migrations
against the target database before running a server or job that needs them. The server image
includes the migration files and supports `bunx drizzle-kit migrate --config=/app/apps/server/drizzle.config.ts`
with the target `DATABASE_URL`.

## Cache refresh rollout and recovery

Deploy the updated server before enabling the Railway writer jobs. An older server that
locks `Printer` first can deadlock with an overlapping map write. Verify its private URL
from the Railway jobs, including with the server asleep.
Both jobs require a successful post-commit refresh. Each endpoint refreshes one server
process; revisit how refreshes reach every process before adding replicas.

Before relying on the independent Eatery job, verify that `@cmumaps/deserializer` is
running the map-only command and that no run of the old truncating deployment is still active.

If dataflow logs `Postgres committed, but server cache refresh failed`, the database update
already committed. After restoring connectivity or fixing authentication, send the appropriate
`POST` with `Authorization: Bearer <token>` using a Keycloak admin or existing service account
access token:

- `POST /admin/caches/rebuild` refreshes the map cache.
- `POST /admin/caches/eateries/rebuild` refreshes the Eatery cache.

For a map sync or full rebuild, retry the endpoints identified in the failure log, or both
if the log does not identify which failed. For an Eatery scrape, retry only the Eatery
endpoint. HTTP `204` confirms each refresh. No database write needs to be repeated.

## Railway failure alerts

Set the shared Railway variable `SLACK_DATAFLOW_WEBHOOK_URL` in the main CMU Maps
environment to an incoming webhook for the existing anonymous-report Slack channel.
The map sync, Eatery job, manual rebuild, snapshot cron, and printer deployment each
attempt one Slack alert when a Railway run reports a failure. The separate
[25Live project](src/scrapers/25live/README.md#railway) needs its own webhook for that
channel. The alert includes the job, exit status, Railway deployment ID when available,
and a shortened error message with URLs and known credentials redacted. It does not
include the stack trace or full job logs.

Slack delivery is best effort and does not change the job's exit status. Local commands
do not send alerts. Build failures, forced termination, and errors that cannot reach
the job's failure handler are not covered. An Eatery job can exit nonzero after committing valid rows, so check the
Railway logs before deciding how to recover.
