# CMU Maps dataflow

Loads campus floorplan JSON from the `cmumaps` S3 bucket and refills the database.

Local imports do not request a cache refresh and can run without the server. Restart a
running local server after populating to reload its caches.

```zsh
bun run --filter @cmumaps/dataflow populate
```

`S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` are required. The script writes through the Drizzle client in `@cmumaps/db`, which reads `DATABASE_URL`.

To load from repo `data/floorplans` instead of S3 (no S3 credentials used):

```zsh
bun run --filter @cmumaps/dataflow populate:local
```

Required local files: `buildings.json`, `placements.json`, `floorplans.json`, `all-graph.json`.
`osm-pois.json` and `printers.json` are optional (empty POIs / no printers if absent).

## Printer snapshot

```zsh
bun run --filter @cmumaps/dataflow scrape:printers
```

This fetches the CMU printer table and replaces `floorplans/printers.json` in the configured
bucket. It reads the map exports in that bucket to resolve `buildingCode`, `floorLevel`, and
`roomName` before publishing. Every Printer must resolve to a mapped Room or Floor, and
Printers may not share a map target. `roomName: null` represents a Floor target.
It requires read access to the map exports and write access to the snapshot, and does not
connect to Postgres. The separate
`@cmumaps/dataflow-printer` Railway service runs once per deployment, with automatic GitHub
deploys triggered only by changes to `src/scrapers/printers/printer.ts`.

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

## Cache refresh rollout and recovery

Deploy the updated server before enabling the updated Railway dataflow service. An old
server locks `Printer` first, which can deadlock with the new refill if they overlap. Verify
its private URL from both the pre-deploy and scheduled environments, including with the
server asleep. Both Railway commands require a successful refresh. The endpoint refreshes
one server process; revisit how refreshes reach every process before adding replicas.

If dataflow logs `Postgres committed, but server cache refresh failed`, the new map is
already in Postgres. After restoring connectivity or fixing authentication, retry
`POST /admin/caches/rebuild` with a Keycloak admin access token or the existing service
account token. A `204` confirms both caches were replaced. No database refill is needed.
