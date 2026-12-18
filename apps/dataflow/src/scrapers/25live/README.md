# 25Live room inventory

This standalone job reads the CMU `spaces.json` endpoint and writes `25live.json`. It includes every location visible to the signed-in account, whether or not it maps to a CMU Maps Room. It preserves maximum capacity, per-layout capacity, and default-layout flags. It does not guess the separate Default Capacity column from the 25Live UI.

## Local

```sh
bun install --frozen-lockfile
node apps/dataflow/node_modules/playwright/cli.js install --no-shell chromium
bun run --filter @cmumaps/dataflow scrape:25live
```

The scraper runs headlessly and reuses the Git-ignored profile at `.cmumaps/25live-profile` in the repository root (override with `PROFILE_DIR`). If sign-in is required, it uses `ANDREW_ID` and `ANDREW_PASSWORD` from the environment. If Duo prompts for approval, approve the push on your device within three minutes. The scraper clicks “Trust browser” if prompted after approval, then verifies the 25Live session before reading inventory. If sign-in times out, the job exits `1` without replacing the snapshot. Never commit a browser profile or a generated inventory.

The local snapshot defaults to `data/25live.json`. Pass `--output /existing/directory/25live.json` to write elsewhere. The default path is in the data submodule.

## Railway

Use [.railway/personal.ts](../../../../../.railway/personal.ts) only with a **separate** Railway project. Confirm the linked project and environment before using `railway config plan --file <absolute-path-to-.railway/personal.ts>`. Never target the existing CMU Maps project with this file. Keep access to the new project restricted to trusted operators, including access to its deployment branch.

The service runs once on qualifying pushes to `main`, with no cron, public domain, or TCP proxy. It requires its own Railway volume at `/profile`; Chromium stores its dedicated profile under `/profile/chromium`. Treat that volume as sensitive session state. Do not copy the local profile to Railway or share the Railway profile.

Set `ANDREW_ID`, `ANDREW_PASSWORD`, `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` on the scraper service in the separate project. Use the existing private bucket with separate credentials scoped to writing `25live.json` if supported. Confirm crash notifications are enabled for the project. The scraper does not retry failed sign-ins or replace the most recent good snapshot when it cannot obtain a validated inventory.

On the first run or after the session expires, watch the deployment logs and approve the Duo push while the job is waiting. If the job already timed out, start a new deployment. The job confirms authentication with the 25Live sign-in status endpoint because the inventory endpoint can return a small anonymous result with HTTP 200.
