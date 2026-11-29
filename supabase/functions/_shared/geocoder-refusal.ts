// Is a failed geocoder response about THIS ROW, or about the ENDPOINT?
//
// pipeline-geo-validate used to treat every non-200 as a per-venue error:
// `if (!res.ok) throw` inside the per-venue loop, so one refusal became N
// refusals. Measured on prod 2026-10-13..19, the live shape was
// `{"errors":5,"candidates":5,"error":"Reverse geocoding HTTP 403"}` — all
// five candidates refused by the same block, 1.1s apart, each one another
// request at a service that had already said no. Two costs: the run spends
// its budget on requests that cannot succeed, and `errors: 5` makes "we are
// blocked" read identically to "five venues each failed for their own
// reason". Nominatim's usage policy caps the public instance at 1 req/sec
// and prohibits bulk use, so continuing to knock is how a soft throttle
// becomes a hard ban.
//
// The split follows the rule this repo already applies to its LLM router: a
// 429 means "too fast", not "broken", and a busy upstream is not our
// failure. Both are nonetheless ENDPOINT-level — the next row will be
// refused for exactly the same reason, so there is nothing to learn by
// asking again inside the same run.
//
// A 404 is deliberately ROW-level and is the one that would be easy to get
// wrong: on a reverse geocode it means "no place at these coordinates",
// which is a real and useful answer about that venue, not a refusal. Same
// for 400/422 — malformed input for one row's coordinates.
export type GeocoderRefusal = 'endpoint' | 'row'

export function geocoderRefusal(status: number): GeocoderRefusal {
  // Blocked, unauthorized, rate-limited, or payment-gated: the endpoint is
  // refusing US, not this coordinate.
  if (status === 401 || status === 403 || status === 402 || status === 429) return 'endpoint'
  // Upstream is unwell. Transient, but transient for every row in the batch.
  if (status >= 500) return 'endpoint'
  // Everything else that reached us with a status is about this row: 404 =
  // nothing at these coordinates, 400/422 = these coordinates are unusable.
  return 'row'
}

/** Human-readable reason for the run summary, so a block is never silent. */
export function refusalReason(status: number): string {
  return geocoderRefusal(status) === 'endpoint'
    ? `geocoder refused the endpoint (HTTP ${status}) — batch aborted`
    : `geocoder HTTP ${status}`
}
