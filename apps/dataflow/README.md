# CMU Maps dataflow

Loads campus floorplan JSON from the `cmumaps` S3 bucket and refills the database.

Local imports do not request a cache refresh and can run without the server. Restart a
running local server after populating to reload its caches.

```zsh
bun run --filter @cmumaps/dataflow populate
```

`S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` are required. The script writes through the Drizzle client in `@cmumaps/db`, which reads `DATABASE_URL`.

## Printer snapshot

```zsh
bun run --filter @cmumaps/dataflow scrape:printers
```

This fetches the CMU printer table and replaces `floorplans/printers.json` in the configured
bucket. It reads the map exports in that bucket to resolve `buildingCode`, `floorLevel`, and
`roomName` before publishing. A missing mapped floor or room is represented by `null`.
It requires read access to the map exports and write access to the snapshot, and does not
connect to Postgres. The separate
`@cmumaps/dataflow-printer` Railway service runs once per deployment, with automatic GitHub
deploys triggered only by changes to `src/scrapers/printers/printer.ts`.

`supportText` is inline Markdown with text and links. To display it as HTML, use a Markdown
renderer with raw HTML disabled and allow `https:`, `http:`, `mailto:`, and `tel:` links.
Do not insert `supportText` directly as HTML.

The deserializer imports the snapshot with the map data. Apply the `Printer` database
migration before deploying the updated deserializer. If the snapshot is missing, the
refill clears `Printer` and continues with the rest of the map data. An invalid snapshot
still aborts before replacing any data.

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
