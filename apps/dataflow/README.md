# CMU Maps dataflow

Loads campus floorplan JSON from a configured S3 bucket and refills the database.

Local imports do not request a cache refresh and can run without the server. Restart a
running local server after populating to reload its caches.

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

Required local files: `buildings.json`, `placements.json`, `rooms.json`, `outlines.json`, and `graph.json`.
`printers.json` is optional (no printers if absent).

Both room files are keyed by building, floor, then room name. `rooms.json` holds `aliases`,
`displayAlias`, `labelPosition`, and `type`; `outlines.json` holds `coordinates`. A room must appear
in both. `displayAlias` sets the map label and is also searchable. A room with a nonempty
`aliases` list must provide `displayAlias`; otherwise population exits with code 1 before
the database refill.
Graph nodes use `roomName` with their own building and floor. UUID-based files are rejected
before the database refill. Apply `0005_room_keys` before the upgraded deserializer and
repopulate from the matching exports so the database and graph use the same canonical map.
The database migration backfills existing room targets and preserves map data where possible.
It merges duplicate rooms, removes unnamed rooms, and leaves their nodes in place without
a room target until the refill installs the pruned graph.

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

The deserializer revalidates the snapshot against the imported map before opening the
refill transaction. If a Room is no longer mapped, its mapped Floor may be used as long
as no other Printer targets that Floor. A missing snapshot still allows a map-only refill
and leaves `Printer` empty. A present but invalid snapshot aborts without replacing data.

Apply the `Printer` database migration before deploying the deserializer. Republish
the printer snapshot after this support-parts change (and any older snapshots that still
contain building-only destinations) before running the stricter refill.
The older Intersection Lounge entry is one example. Its replacement targets MMC Floor A,
the street level shown on the [CMU Housing plan](https://www.cmu.edu/housing/our-communities/residences/floor-plans/margaret-morrison-apartments/mma_101-105_street_level.pdf).

## Data snapshot

The `@cmumaps/snapshot` Railway job runs daily at 08:00 UTC, the same time as the
deserializer. It reads `buildings.json`, `placements.json`, `rooms.json`, `outlines.json`,
`graph.json`, `printers.json`, and `roomspecs.json` from the S3 bucket root and mirrors them into the root of the
`scottylabs-labrador/cmumaps-data` repository (the `data` submodule). It validates the
files before committing and writes them with two-space indentation and a trailing newline,
regardless of the input formatting. In `placements.json`, `rooms.json`, and `outlines.json`,
each building's floor keys follow `FLOOR_LEVEL_ORDER` in `@cmumaps/common`. If any
floor key is unlisted, the job reports the file, building, and floor and exits with
code 1 before committing anything. All seven files are required for the snapshot job. A
missing or invalid file aborts the sync before any commit. `roomspecs.json` contains the
25Live Location inventory, including spaces with no mapped Room. It is not used to
populate the database.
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

The daily Railway job refills the campus map and rebuilds the server's map caches, then scrapes
CMU Dining directly into PostgreSQL and rebuilds the server's Eatery cache. Pushes to the watched dataflow and schema files also run this
sequence. Eatery data is not stored in S3.

To refresh just the eateries against a migrated, populated local database, run:

```zsh
bun run --filter @cmumaps/dataflow populate:eateries
```

Append `--dry-run` to print the proposed rows and omissions as JSON without changing the
database. Both modes check the live dining list against the explicit mapping in
`src/scrapers/eateries/targets.ts`. CMU Dining does not publish Rooms, so a person picks each
one. Entries use the building code, floor, and room name. The floor is checked before storing
the Room's `(buildingCode, roomName)` target. When a new concept appears, find its Room in the
floorplan and add a line with the evidence. More than one concept can share a Room. An eatery
with no Room, such as a food truck, can instead point at the nearest outside node to a
coordinate (within 30 m, or the eatery is omitted).

A complete scrape replaces the Eatery table in one transaction. If a mapping is missing or its
Room no longer exists, the job **commits the valid rows**, reports each omitted concept, and
exits `1`. Fix the mappings and rerun the eatery command. An unreadable source is different:
the scraper does not start a replacement. The map refill clears eateries along with the other
map tables, so they are empty after a committed refill until the scraper writes them again. A
failed standalone fetch leaves the previous rows intact.

The server keeps Eateries in their own search cache, separate from the map caches, so each job
rebuilds only the data it changed. The daily job (`populate:daily`) passes `--require-refresh`
to both steps. The Eatery step rebuilds the Eatery cache (`POST /admin/caches/eateries/rebuild`)
after the Eatery write commits, including when some concepts were omitted. If the refill commits
but the scrape cannot read CMU Dining, the job fails and the server keeps serving the previous
Eateries until you rerun the scrape or restart it. If the Eatery rebuild fails, the rows are
already committed: retry that endpoint as described below. Local `populate:eateries` runs do not
rebuild, so restart the local server afterward.

Eatery schedules store opening intervals and all Pittsburgh calendar dates published by CMU
Dining, including dates marked `CLOSED`. An unlisted date is not evidence of closure. Rows
written before the schedule migration have no published dates until the next scrape.

Apply database migrations before the eatery job runs. The server's pre-deploy applies them,
so deploy the server first.

## Cache refresh rollout and recovery

Deploy the updated server before enabling the updated Railway dataflow service. An old
server locks `Printer` first, which can deadlock with the new refill if they overlap. Verify
its private URL from both the pre-deploy and scheduled environments, including with the
server asleep. Both Railway commands require a successful refresh. Each endpoint refreshes
one server process; revisit how refreshes reach every process before adding replicas.

If dataflow logs `Postgres committed, but server cache refresh failed`, the new map is
already in Postgres. After restoring connectivity or fixing authentication, retry
`POST /admin/caches/rebuild` with a Keycloak admin access token or the existing service
account token. A `204` confirms both caches were replaced. No database refill is needed. If the
log names the Eatery cache, call `POST /admin/caches/eateries/rebuild` instead, which replaces
only the Eatery cache.

## Railway failure alerts

Set the shared Railway variable `SLACK_DATAFLOW_WEBHOOK_URL` in the main CMU Maps
environment to an incoming webhook for the existing anonymous-report Slack channel.
The population pre-deploy and cron runs, snapshot cron run, and printer deployment
each attempt one Slack alert when a job reports a failure. The separate
[25Live project](src/scrapers/25live/README.md#railway) needs its own webhook for that
channel. The alert includes the job, exit status, Railway deployment ID when available,
and a shortened error message with URLs and known credentials redacted. It does not
include the stack trace or full job logs.

Slack delivery is best effort and does not change the job's exit status. Local commands
do not send alerts. Build failures, forced termination, and errors that cannot reach
the job's failure handler are not covered. An Eatery job can exit nonzero after committing valid rows, so check the
Railway logs before deciding how to recover.
