#!/bin/sh
set -eu
umask 077

if ! mountpoint -q /profile; then
    echo "The 25Live profile volume must be mounted at /profile." >&2
    exit 1
fi
export PROFILE_DIR=/profile/chromium

exec bun apps/dataflow/src/scrapers/25live/index.ts --s3
