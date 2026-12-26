# Stellic course-sections scraper

This local, on-demand CLI scrapes a term's CMU course sections from Stellic
(`/planner/searchcourses/` and `/planner/getcoursesections/`), strips per-student
registration and eligibility fields, validates the result against
`stellicCoursesSchema`, and uploads canonically ordered minified
`stellic-courses.json` to the S3 bucket root with read-back verification. Once
uploaded, the daily `@cmumaps/snapshot` job mirrors `stellic-courses.json` into
`scottylabs-labrador/cmumaps-data`.

## Why this is local-only (not on Railway)

Do not deploy this scraper on Railway:

- A full Pittsburgh term has roughly 3,500 courses and takes about 25 to 30
  minutes with batch pauses to avoid Stellic HTTP 429 rate limits.
- Course sections only need to be refreshed once per semester (or occasionally
  during add/drop), well past Duo's 30-day trust window.
- Running locally with a copied browser `Cookie` header is simpler and avoids
  maintaining an extra Railway service, Playwright image, or Duo session for an
  infrequent manual run.

## Copying your Stellic `Cookie` header

1. Sign in to `https://academicaudit.andrew.cmu.edu/app/courses` in your browser.
2. Open DevTools -> **Network** and reload or trigger any request to
   `academicaudit.andrew.cmu.edu` (for example `getstudentprofile/` or
   `searchcourses/`).
3. Copy the request's `Cookie` header value (it must include both `sessionid`
   and `csrftoken`).

Never commit Stellic cookies or store them in `secretspec.toml`.

## Running

From the repository root (uses `apps/dataflow/secretspec.toml` for S3
credentials only):

```sh
bun run --filter @cmumaps/dataflow scrape:stellic
```

At the prompt, paste the `Cookie` header (a leading `Cookie:` prefix or
surrounding quotes are stripped automatically) and press Enter.

You can also supply the cookie non-interactively:

```sh
# Pipe from the macOS clipboard
pbpaste | bun run --filter @cmumaps/dataflow scrape:stellic

# Read from a private local file (delete it afterwards)
bun run --filter @cmumaps/dataflow scrape:stellic --cookie-file /tmp/stellic.cookie
```

### Quick local smoke test (without touching S3)

```sh
pbpaste | bun run --filter @cmumaps/dataflow scrape:stellic --limit 5 --out /tmp/stellic-smoke.json --batch-pause-ms 0
```

## Options

| Flag                                         | Env var                  | Default                      | Description                                                          |
| -------------------------------------------- | ------------------------ | ---------------------------- | -------------------------------------------------------------------- |
| `--semester <1\|2\|3\|fall\|spring\|summer>` | `STELLIC_SEMESTER`       | Stellic's `current_semester` | Target semester (`1` Fall, `2` Spring, `3` Summer).                  |
| `--year <YYYY>`                              | `STELLIC_YEAR`           | Stellic's `current_year`     | Target calendar year; `logical_year` is computed from `term_joined`. |
| `--campus <id\|all>`                         | `STELLIC_CAMPUS_ID`      | `1` (Pittsburgh)             | Campus filter passed to Stellic.                                     |
| `--concurrency <n>`                          | `STELLIC_CONCURRENCY`    | `4`                          | Concurrent HTTP requests to Stellic.                                 |
| `--batch-size <n>`                           | `STELLIC_BATCH_SIZE`     | `250`                        | Number of courses per batch before pausing.                          |
| `--batch-pause-ms <ms>`                      | `STELLIC_BATCH_PAUSE_MS` | `90000`                      | Pause between discovery and each batch.                              |
| `--cookie-file <path>`                       | `STELLIC_COOKIE_FILE`    | Interactive prompt / stdin   | Private local file containing the `Cookie` header.                   |
| `--out <path>`                               |                          | Upload to S3                 | Write minified JSON to a local path instead of S3.                   |
| `--limit <n>`                                |                          | All courses                  | Cap the run to `n` courses (requires `--out`).                       |

## Behavior and safety

- **Sanitization**: Strips per-student entry, course, and section fields
  (`current`, `is_registered`, `registration_status`, `allow_drop`,
  `allow_register`, and related flags) before schema validation.
- **Rate-limit handling**: On HTTP 429, all workers share a cooldown (honoring
  `Retry-After`, defaulting to 120s) and step down concurrency toward `1`.
- **Fail-fast checks**: Aborts without writing if authentication expires (HTTP
  401/403, redirect to `login.cmu.edu`, or missing XSSI prefix), if any
  `searchcourses` page fails, if section dates do not match the requested term,
  or if more than 1% of courses fail after retries.
