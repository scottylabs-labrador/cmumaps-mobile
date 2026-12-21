# 25Live room inventory

This standalone job reads the CMU `spaces.json` endpoint and writes `roomspecs.json`. It includes every location visible to the signed-in account, whether or not it maps to a CMU Maps Room. It preserves maximum capacity, per-layout capacity, and default-layout flags. It does not guess the separate Default Capacity column from the 25Live UI.

## Local

```sh
bun install --frozen-lockfile
node apps/dataflow/node_modules/playwright/cli.js install --no-shell chromium
bun run --filter @cmumaps/dataflow scrape:25live
```

The scraper runs headlessly and reuses the Git-ignored profile at `.cmumaps/25live-profile` in the repository root (override with `PROFILE_DIR`). If sign-in is required, it uses `ANDREW_ID` and `ANDREW_PASSWORD` from the environment. If Duo prompts for approval, approve the push on your device within three minutes. The scraper clicks “Trust browser” if prompted after approval, then verifies the 25Live session before reading inventory. If sign-in times out, the job exits `1` without replacing the snapshot. Never commit a browser profile or a generated inventory.

The local snapshot defaults to `data/roomspecs.json`. Pass `--output /existing/directory/roomspecs.json` to write elsewhere. The default path is in the data submodule.

## Railway

Use [.railway/personal.ts](../../../../../.railway/personal.ts) only with a **separate** Railway project. Confirm the linked project and environment before using `railway config plan --file <absolute-path-to-.railway/personal.ts>`. Never target the existing CMU Maps project with this file. Keep access to the project restricted to trusted operators.

The service is manual-only, with no connected GitHub source, cron, public domain, or TCP proxy. A push does not deploy anything.

Review the commit, including build and dependency changes, before deploying. Deployed code can access the service credentials and saved Chromium session. From the repository root, replace `REVIEWED_SHA` with the full commit SHA and upload it from a fresh worktree:

```sh
git worktree add --detach ../cmumaps-25live-deploy REVIEWED_SHA
(
  cd ../cmumaps-25live-deploy &&
    railway up \
      --project 15205a35-b555-4a97-bff8-98feb778b6a9 \
      --environment 48bf6cfb-47fc-4bd0-aff9-8baacc98bc16 \
      --service 0fe67d12-6445-4417-aff9-66aab3a68c55
)
```

The service requires its own Railway volume at `/profile`; Chromium stores its dedicated profile under `/profile/chromium`. Treat that volume as sensitive session state. Do not copy the local profile to Railway or share the Railway profile.

Set `ANDREW_ID`, `ANDREW_PASSWORD`, `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` as shared variables in the separate project's Railway environment. Both scrapers reference those variables. Use the existing private bucket and, if supported, scope the shared credentials to writing `roomspecs.json`, reading and writing `25live-rooms.json`, and writing `reservations.json`. Confirm crash notifications are enabled for the project. The inventory scraper does not retry failed sign-ins or replace the most recent good snapshot when it cannot obtain a validated inventory.

Set the shared `SLACK_DATAFLOW_WEBHOOK_URL` to a separate incoming webhook for the
existing anonymous-report Slack channel. The scraper attempts one alert when it fails.
Railway enforces the `/profile` mount before starting the container, so a missing mount
does not trigger an in-app Slack alert.

Watch the deployment logs for `Detected Duo` and approve the push while the job is waiting. A new deployment can require approval even if the previous run just signed in: the Railway volume preserves the Chromium profile, but Chromium drops session-only sign-in cookies when it closes. If the job already timed out, start a new deployment. The job confirms authentication with the 25Live sign-in status endpoint because the inventory endpoint can return a small anonymous result with HTTP 200.

For unattended runs, ask the CMU 25Live administrator whether an approved API or scheduled export can provide the same room inventory. The browser scraper uses the interactive CMU sign-in flow and cannot guarantee that a deployment will run without Duo approval.

## Daily room and reservation refresh

The separate `@cmumaps/25live-reservations` service in `.railway/personal.ts` runs at
07:00 UTC (2:00 a.m. EST, 3:00 a.m. EDT), one hour before the deserializer and
snapshot jobs. It uses the same Dockerfile and sign-in flow with a separate profile
volume. Upload reviewed code manually. The reservations service uses the same shared
Railway variables as the inventory service.

To run the reservations scraper as part of a manual deploy, upload from the reviewed
worktree. Once Railway shows the new deployment is ready, trigger it without
waiting for the 07:00 UTC schedule.

```sh
project=15205a35-b555-4a97-bff8-98feb778b6a9
environment=48bf6cfb-47fc-4bd0-aff9-8baacc98bc16
service=@cmumaps/25live-reservations
railway up --project "$project" --environment "$environment" --service "$service"
# Wait for the new deployment to be ready before triggering a run.
railway cron run --project "$project" --environment "$environment" --service "$service"
```

Check the run in Railway and approve Duo if prompted. Do not use a pre-deploy
command for this run: Railway does not mount the Chromium profile there.

The job reads the plain `spaces.json` endpoint and refreshes the previous S3
`25live-rooms.json`, preserving known map targets and pruning IDs that no
longer appear. New or unmapped IDs are reported in one best-effort Slack
warning and omitted from the room file until mapped. No mappings are guessed.

The job requests the current and next Pittsburgh calendar weeks (Monday
through the following Sunday). It groups every returned reservation by space
ID, including unmapped locations, and omits only `spaces.space_favorite`. A verified
session and recognized empty calendar produce `{}`. Both responses are
validated before the two minified S3 writes. If the second write fails, the
next run can retry it; the two writes are not atomic.

For a manual run with S3 credentials configured:

```sh
bun apps/dataflow/src/scrapers/25live/reservations.ts
```

Set `PROFILE_DIR` to a dedicated Chromium profile directory for this command.
