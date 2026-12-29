#!/usr/bin/env bash
# Manual, single-current-chunk recovery. Never deploys or purges a cache prefix.
set -euo pipefail

SITE='https://queer.guide'
path="${1:-}"
mode="${2:---plan}"
if [[ ! "$path" =~ ^/assets/js/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{6,}\.js$ ]] ||
   [[ "$mode" != '--plan' && "$mode" != '--execute' ]] || [[ $# -gt 2 ]]; then
  echo 'Expected exactly one current /assets/js/<name>-<hash>.js path and optional --execute.' >&2
  exit 2
fi
url="$SITE$path"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
nonce="one-asset-$(date +%s)-$$-$RANDOM"
curl_opts=(--silent --show-error --connect-timeout 5 --max-time 15 --proto '=https')

build_id() {
  local build
  build=$(curl "${curl_opts[@]}" --fail "$SITE/build-id.txt?cb=$nonce-$1")
  [[ "$build" =~ ^[0-9a-f]{40}$ ]] || { echo 'Build ID unavailable, no purge.' >&2; return 1; }
  printf '%s' "$build"
}

probe_js() {
  local probe=$1 variant=$2 meta
  local probe_opts=("${curl_opts[@]}")
  if [[ "$variant" == 'origin' ]]; then
    probe_opts+=(-H "Origin: $SITE" -H 'Sec-Fetch-Mode: cors' -H 'Sec-Fetch-Dest: script')
  fi
  meta=$(curl "${probe_opts[@]}" -o /dev/null -w '%{http_code}|%{content_type}' "$probe")
  [[ "$meta" =~ ^200\|(application/javascript|text/javascript|application/ecmascript)(\;.*)?$ ]]
}

before=$(build_id before)
manifest_meta=$(curl "${curl_opts[@]}" -o "$tmp/asset-list" -w '%{http_code}|%{content_type}' "$SITE/asset-list.txt?cb=$nonce")
if [[ ! "$manifest_meta" =~ ^200\|text/plain(\;.*)?$ ]] ||
   ! grep -Fxq -- "$path" "$tmp/asset-list"; then
  echo 'The exact asset is not present in the current JavaScript manifest. No purge.' >&2
  exit 1
fi
if ! probe_js "$url?cb=$nonce-plain" plain || ! probe_js "$url?cb=$nonce-origin" origin; then
  echo 'Cache-busted current asset is not HTTP 200 JavaScript in both variants. No purge.' >&2
  exit 1
fi
after=$(build_id after)
if [[ "$before" != "$after" ]]; then
  echo 'The live build changed during validation. Retry after deployment finishes. No purge.' >&2
  exit 1
fi

echo "Validated $path against live build $before and both fresh JavaScript variants."
if [[ "$mode" == '--plan' ]]; then
  echo 'Plan only: would purge this exact URL and the same URL with Origin https://queer.guide.'
  exit 0
fi
if [[ ! "${CLOUDFLARE_ZONE_ID:-}" =~ ^[a-fA-F0-9]{32}$ || -z "${CLOUDFLARE_PURGE_TOKEN:-}" ]]; then
  echo 'Dedicated scoped Cloudflare purge credentials are unavailable. No purge.' >&2
  exit 1
fi
body=$(jq -cn --arg url "$url" --arg origin "$SITE" '{files:[$url,{url:$url,headers:{Origin:$origin}}]}')
if ! curl "${curl_opts[@]}" --fail -X POST \
    "https://api.cloudflare.com/client/v4/zones/$CLOUDFLARE_ZONE_ID/purge_cache" \
    -H "Authorization: Bearer $CLOUDFLARE_PURGE_TOKEN" \
    -H 'Content-Type: application/json' --data "$body" -o "$tmp/result" ||
   ! jq -e '.success == true' "$tmp/result" >/dev/null; then
  echo 'Targeted Cloudflare purge failed; no fallback or global flush was attempted.' >&2
  exit 1
fi
echo 'Purged exactly two cache keys: the URL and its Origin variant.'
for attempt in 1 2 3; do
  if probe_js "$url" plain && probe_js "$url" origin; then
    echo 'Both plain URL variants now return HTTP 200 JavaScript from this runner.'
    echo 'The affected browser/region still needs independent verification.'
    exit 0
  fi
  [[ $attempt == 3 ]] || sleep 3
done
echo 'Purge accepted but verification still failed from this runner; no additional purge attempted.' >&2
exit 1
