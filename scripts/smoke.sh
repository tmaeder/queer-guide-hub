#!/usr/bin/env bash
# Post-deploy smoke test for the search proxy.
# Usage:  SEARCH_URL=https://... bash scripts/smoke.sh

set -euo pipefail
: "${SEARCH_URL:?set SEARCH_URL}"

pass=0; fail=0
check() {
	local name=$1 body=$2 needle=$3
	if printf '%s' "$body" | grep -q "$needle"; then
		echo "  ✓ $name"; pass=$((pass+1))
	else
		echo "  ✗ $name"; fail=$((fail+1))
	fi
}

echo "== /health =="
if curl -sSf "$SEARCH_URL/health" >/dev/null 2>&1; then
	echo "  ✓ health 200"; pass=$((pass+1))
else
	echo "  ✗ health 200"; fail=$((fail+1))
fi

echo "== /search =="
resp=$(curl -sS -X POST "$SEARCH_URL/search" -H 'content-type: application/json' \
	-d '{"query":"gay bar","session_id":"smoke-test","debug":true,"hitsPerPage":3}')
printf '%s' "$resp" | head -c 300; echo
check "hits field"           "$resp" '"hits":'
check "facetDistribution"    "$resp" 'facetDistribution'
debug_ok=$(node -e '
	const { debug } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
	console.log(Boolean(debug && (
		["typesense", "algolia"].includes(debug.backend) ||
		(debug.backend === "pg" && typeof debug.biasApplied === "boolean")
	)));
' <<< "$resp")
check "debug block"          "$debug_ok" '^true$'

echo "== /autocomplete =="
ac=$(curl -sS -X POST "$SEARCH_URL/autocomplete" -H 'content-type: application/json' \
	-d '{"query":"ber","limit":5}')
check "suggestions field"    "$ac" '"suggestions":'

echo "== /trending =="
tr=$(curl -sS -X POST "$SEARCH_URL/trending" -H 'content-type: application/json' \
	-d '{"types":["venue","event"],"limit":5}')
check "trending field"       "$tr" '"trending":'

# entity_id is a fixed, valid v4 dummy UUID — the worker rejects the nil UUID
# since the validation hardening, and a constant id keeps smoke writes
# idempotent/recognizable (session_id stays "smoke-test").
echo "== /track =="
cookie_jar=$(mktemp)
trap 'rm -f "$cookie_jar"' EXIT
track_body='{"session_id":"smoke-test","event_type":"click","entity_type":"venue","entity_id":"00000000-0000-4000-8000-00000000dead","metadata":{"source":"smoke"}}'

# The first request intentionally does not write: it mints the signed session
# cookie that protects /track from arbitrary server-side callers. The second
# request proves that a browser-style round trip can still record telemetry.
bootstrap=$(curl -sS -c "$cookie_jar" -X POST "$SEARCH_URL/track" -H 'content-type: application/json' \
	-d "$track_body")
check "track bootstrap"      "$bootstrap" '"reason":"unverified_session"'
tk=$(curl -sS -b "$cookie_jar" -X POST "$SEARCH_URL/track" -H 'content-type: application/json' \
	-d "$track_body")
check "track ok"             "$tk" '"ok":true'

echo "== /feedback =="
fb=$(curl -sS -X POST "$SEARCH_URL/feedback" -H 'content-type: application/json' \
	-d '{"session_id":"smoke-test","vote":"up","entity_type":"venue","entity_id":"00000000-0000-4000-8000-00000000dead","query":"bar"}')
check "feedback ok"          "$fb" '"ok":true'

echo
echo "Passed: $pass   Failed: $fail"
test "$fail" -eq 0
