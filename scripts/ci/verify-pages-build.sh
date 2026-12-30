#!/usr/bin/env bash
set -euo pipefail

# Different Cloudflare edges can briefly serve different builds after promotion.
url="${E2E_BASE_URL:?}/build-id.txt?$1=$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$2"
for attempt in {1..11}; do
  live_sha=$(curl --fail --silent --show-error --max-time 8 \
    -H 'Cache-Control: no-cache' "$url-$attempt")
  if [[ "$live_sha" == "${GITHUB_SHA:?}" ]]; then
    exit 0
  fi
  if (( attempt < 11 )); then sleep 3; fi
done
echo "::error::Production build mismatch ($1 $2): expected $GITHUB_SHA, got ${live_sha:-<empty>}."
exit 1
