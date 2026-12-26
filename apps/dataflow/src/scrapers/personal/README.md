# Personal scraper: 25Live and TartanConnect daily refresh

This standalone job reads the extended CMU 25Live `spaces.json` endpoint and
the reservation calendar, then writes `25live-rooms.json` and
`reservations.json` to S3.

## Schedule and Railway

Use [.railway/personal.ts](../../../../../.railway/personal.ts) only with a **separate** Railway project. Confirm the linked project and environment before using `railway config plan --file <absolute-path-to-.railway/personal.ts>`. Never target the existing CMU Maps project with this file. Keep access to the project restricted to trusted operators.

The `@cmumaps/personal` service runs daily at 05:00 UTC (midnight EST, 1 a.m. EDT),
one hour before the deserializer and snapshot jobs. It is manual-deploy only, with no
connected GitHub source, public domain, or TCP proxy. A push does not deploy anything.

Review the commit, including build and dependency changes, before deploying. Deployed code can access the service credentials and saved Chromium session. From the repository root, run the deploy script to upload `HEAD` from a temporary detached worktree and trigger a cron run without waiting for the 05:00 UTC schedule:

```sh
bun run --filter @cmumaps/dataflow deploy:personal
```

Check the run in Railway and approve Duo if prompted. Do not use a pre-deploy
command for this run: Railway does not mount the Chromium profile there.

The service requires its own Railway volume at `/profile`; Chromium stores its dedicated profile under `/profile/chromium`. Treat that volume as sensitive session state. Do not copy the local profile to Railway or share the Railway profile.

Set `ANDREW_ID`, `ANDREW_PASSWORD`, `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` as shared variables in the separate project's Railway environment. Use the existing private bucket and, if supported, scope the shared credentials to reading and writing `25live-rooms.json` and writing `reservations.json`. Confirm crash notifications are enabled for the project. The scraper does not retry failed sign-ins or replace the most recent good snapshot when it cannot obtain a validated response.

Set the shared `SLACK_DATAFLOW_WEBHOOK_URL` to a separate incoming webhook for the
existing anonymous-report Slack channel. The scraper attempts one alert when it fails.
Railway enforces the `/profile` mount before starting the container, so a missing mount
does not trigger an in-app Slack alert.

Watch the deployment logs for `Detected Duo` and approve the push while the job is waiting. A new deployment can require approval even if the previous run just signed in: the Railway volume preserves the Chromium profile, but Chromium drops session-only sign-in cookies when it closes. If the job already timed out, start a new run. The job confirms authentication with the 25Live sign-in status endpoint because the spaces endpoint can return a small anonymous result with HTTP 200.

## Behavior

The job reads `spaces.json?scope=extended&include=layouts+features+categories+text+attributes+hours+contacts+direct_schedule` and refreshes the previous S3
`25live-rooms.json`, preserving known map targets and pruning IDs that no
longer appear. New or unmapped IDs are reported in one best-effort Slack
warning and omitted from the room file until mapped. No mappings are guessed.

The job requests the current and next Pittsburgh calendar weeks (Monday
through the following Sunday). It groups every returned reservation by space
ID, including unmapped locations, and omits only `spaces.space_favorite`. A verified
session and recognized empty calendar produce `{}`. Both responses are
validated before the two minified S3 writes. If the second write fails, the
next run can retry it; the two writes are not atomic.

## TartanConnect events

The same run also signs in to TartanConnect through its Andrew ID login, in the
same browser session, so the CMU Duo approval above covers both. It reads the
signed-in `mobile_events_list` once, keeps six fields per event, and writes
minified `tartanconnect-events.json` to S3, then reads it back to verify it.
The shared S3 credentials must allow writing that key.

This step runs after the 25Live reads and never blocks them: 25Live publishes
first. If TartanConnect fails, the job posts a separate Slack alert under
`@cmumaps/tartanconnect` and exits non-zero. The endpoint is listed as
disallowed in TartanConnect's `robots.txt`; the job makes one request per run.

## Stellic courses (`@cmumaps/stellic`)

[.railway/personal.ts](../../../../../.railway/personal.ts) also declares an
on-demand `@cmumaps/stellic` service in the same separate Railway project, built
from [apps/dataflow/src/scrapers/stellic/Dockerfile](../stellic/Dockerfile) and
[Dockerfile.dockerignore](../stellic/Dockerfile.dockerignore). It has no cron
schedule and no persistent volume: each run uses an ephemeral `/tmp/chromium`
profile (`restartPolicyType: "NEVER"`), extracts the Stellic session cookies,
closes Chromium, scrapes the term's course sections, and publishes
`stellic-courses.json` to S3.

From the repository root, upload `HEAD` and run it once:

```sh
bun run --filter @cmumaps/dataflow deploy:stellic
```

Watch the deployment logs for `Detected Duo` and approve the push when prompted.
The shared S3 credentials must allow writing `stellic-courses.json`.

## Local

For a manual run with S3 credentials configured:

```sh
bun install --frozen-lockfile
node apps/dataflow/node_modules/playwright/cli.js install --no-shell chromium
PROFILE_DIR=.cmumaps/personal-profile bun run --filter @cmumaps/dataflow scrape:personal
```

Set `PROFILE_DIR` to a dedicated Chromium profile directory for this command. Never commit a browser profile.
