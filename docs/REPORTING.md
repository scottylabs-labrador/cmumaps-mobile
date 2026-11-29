# Report delivery

The report dialog offers Email (the existing device-mail handoff) and Anonymous
report (`POST /reports`). Both include the message, app path (including route
source/destination when present), app version, and OS/version. Anonymous requests
omit account credentials; the server does not look up the reporter or forward
their IP address. The path or message may still disclose locations or information
the user provides. Hosting infrastructure can retain ordinary request metadata.

## Slack setup

1. Create a Slack app at https://api.slack.com/apps.
2. Activate Incoming Webhooks and add a webhook to the desired reports channel.
3. Set `SLACK_REPORT_WEBHOOK_URL` on the **server**, never in the mobile environment.
   In Railway, use the backend service's Variables page.
4. For local development, add the `SLACK_REPORT_WEBHOOK_URL` field to the Bao item
   `cmumaps-mobile/local/server`. `apps/server/secretspec.toml` references that field
   through the local profile. Restart the server after configuring it.

The webhook URL is a secret: do not commit it, paste it into issue reports, or log
it. Messages appear as the Slack app in the webhook's configured channel. No bot
token or separate channel ID is needed. An absent/empty webhook disables anonymous
delivery with HTTP 503 without preventing startup; Email remains available.

## Operational behavior

Reports are not stored in the application database. Slack delivery has an
eight-second timeout; only a successful Slack response produces HTTP 204.
Failures are sanitized and return HTTP 502. Neither client nor server
automatically retries, because a timeout can occur after Slack accepted a message.
Manual retries can therefore produce duplicates.

Input is limited to 3,000 message characters, 2,000 path characters, and 100
characters each for app version and platform. Unexpected fields are rejected.
Slack blocks use plain text to avoid user-controlled mentions and markup.

A bounded per-process limiter permits five attempts per ten minutes per direct
connection address and returns HTTP 429 afterward. It does not trust arbitrary
forwarded headers. Behind a tunnel/reverse proxy, multiple users may share this
address and quota. Before scaling or exposing to substantial traffic, configure
verified proxy trust and an edge/distributed rate limit; this in-memory backstop
resets on restart and is not shared across replicas.

Live delivery requires a configured webhook. Automated tests mock Slack and
never send real messages.
