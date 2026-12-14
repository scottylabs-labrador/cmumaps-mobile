# CMU Maps dataflow

Loads campus floorplan JSON from the `cmumaps` S3 bucket and refills the database.

The server does not need to be running. Restart it afterward so the in-memory search index and graph cache rebuild.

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
migration before deploying the updated deserializer. The snapshot may be absent while the
`Printer` table is empty. After the first import, a missing or invalid snapshot aborts the
refill without replacing existing data.
