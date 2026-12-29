# Read-only GayCities archive evidence audit (historical pilot)

This standalone Python 3.11+ standard-library CLI is deliberately **not** the old
GayCities archive backfill, the preventive producer/validator/writer fix, a
crawler job, a SQL statement, or an update route. It never accesses a database,
loads a credential, stages/publishes an event, or rewrites an existing field.
It only audits public, non-sensitive historical event metadata from an explicit
staff-reviewed manifest. A confirmed candidate is research evidence, not approval
to make a correction.

## Run an explicitly scoped pilot

Start with a fresh read-only staff export of the ten previously repaired archive
controls (expected outcome: already-correct if all captures independently agree),
then a small stratified set of singleton historical receipts. A control may
legitimately hold if its older capture conflicts or is unavailable; do not
override this. Do not commit actual manifests or results to GitHub; retain them
only in the authorized audit workspace. Do not include attendees, profiles,
private events, restricted or sensitive events, descriptions, or raw receipt
payloads. Do not infer modern venue/city from a metro alone.

Run the offline tests before network access:

    python3 -B -m unittest discover -s scraper/scripts -p 'test_gaycities_archive_audit.py'

Then, only when the bounded manifest is authorized, run from the repository:

    python3 -B scraper/scripts/gaycities_archive_audit.py /private/audit/manifest.json > /private/audit/report.json

The manifest limit is 20 rows, 512 KiB, 12 exact CDX records per event and no
more than 80 HTTP requests including retries and robots per run. There is a
3-second minimum inter-request delay, respecting the robots crawl delay, bounded
exponential backoff and Retry-After. Access restrictions, redirects, disallowed
robots paths, rate limits exceeding the budget, and oversized responses fail
closed. No headless browser, proxy rotation, identity substitution, login or
CAPTCHA bypass. Only Internet Archive URLs are requested; no live publisher
requests. Network evidence is not persisted by the process; cache contents are
derived event evidence, never HTML.

### Manifest schema (version 1)

Every element has exactly four keys: expected_fingerprint (pinned staff worklist
snapshot fingerprint), current (fresh independently exported current fields),
from and to (inclusive ISO dates around the event-era capture horizon).
The following synthetic current object illustrates *format*, not a real event:

    {
      "event_id": "a1234567-ab12-4abc-8abc-a123456789ab",
      "numeric_id": "123",
      "original": "http://sanfrancisco.gaycities.com/events/123-synthetic",
      "source_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "source_count": 1,
      "title": "Synthetic Public Reading",
      "city": "San Francisco",
      "region": "California",
      "timezone": "America/Los_Angeles",
      "start_utc": "2011-10-14T18:00:00Z",
      "end_utc": "2011-10-14T21:00:00Z",
      "start_precision": "minute",
      "end_precision": "minute",
      "public": true,
      "restricted": false,
      "sensitive": false,
      "canonical": true,
      "completed": true,
      "seo_indexable": false,
      "human_edited": false,
      "other_conflicts": false
    }

The root manifest is {"version": 1, "rows": [ ... ]}. Each current object must
contain only the exact fields above. The staff exporter must derive
source_sha256 from the **unchanged exact original single native source receipt**,
not from a reconstructed URL or archive HTML, and preserve its literal original
URL. Canonical city name/region/zone must already have independent evidence, and
the zone must also agree with the curated GayCities metro in
scraper/src/sources/gaycities/metros.json. City or region wording that doesn't
match capture evidence is a hold, not a fuzzy match.

The exporter must mark other_conflicts true for ambiguous identity, overlapping
occurrences/duplicate candidates, parent/donor or other references requiring
review, competing receipts, pending review repairs, unreconciled previous
date/time or CMS revisions, inconsistent provenance, or other uncertain
eligibility. Mark human_edited true if there is a human time edit even when
the corrected record is a control. A known, reconciled pilot correction alone
is not an unresolved other_conflicts finding; any actual unresolved conflict
still holds the control before network access. Both access/privacy booleans must be known from source data;
unknown is not false. The audit never reads database values itself.

Pin expected_fingerprint **before** the fresh export. Use SHA-256 of UTF-8
canonical JSON for the entire pinned current object: Python
json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).
The audit recomputes this over current and requires equality before network
access. A changed or incomplete export must hold; never re-sign an unexplained
changed record. A subsequent eventual correction still needs a fresh native
precondition check, exact per-row diff, human/source review, approved bounded
scope and audit receipt; this CLI performs none of those mutations.

### Evidence and results

- Query CDX using the exact exported original and bounded from/to, no wildcard,
  URL-key collapse, or reconstructed HTTPS slug. Preserve timestamp, original,
  status, mimetype and digest. More than 12 rows means unknown completeness
  and holds; no sample or last-capture preference. An exact empty CDX result
  means no capture **in this window**, not permanent archive absence.
- Retrieve each eligible record using its literal archived original and
  timestamp. Never follow a redirect. Require the actual final replay URL to
  equal the requested exact URL; independently hash the returned bytes.
  CDX digest is retained as archive metadata, not conflated with body SHA-256.
- Accept only the old event-header/profile-top-L/.subinfo template with exactly
  matching event title, numeric ID/allowlisted host and visible city/region.
  Where available, canonical/OG and Event JSON-LD identity and explicit bounds
  must agree. This initial parser intentionally holds newer or unfamiliar
  templates, date-only records, missing ends, ambiguous midnight semantics,
  changed dates, conflicting captures or insufficient evidence.
- Both visible clocks must be explicit, both local-to-UTC conversions reversible,
  ordered and at most 24 hours in duration. No invented overnight end or
  offset. Ambiguous/nonexistent wall times and clocks within one day of offset
  transitions hold. A mismatching structured offset/visible schedule holds.
- Compare **every** bounded capture, even captures sharing a CDX digest. A
  missing/ambiguous/retryable capture holds the event rather than preferentially
  selecting a good page. Repeated identical captures demonstrate consistency,
  not independent sources. A single exact event capture can be useful candidate
  evidence but still needs independent review.
- Each successful capture includes only verified event title, city/region/zone,
  local and UTC minute bounds, CDX metadata, exact verified final URL and body
  hash. Failed captured rows retain bounded CDX evidence and reason. Full page
  HTML, descriptions, attendee names, handles and profiles are not emitted or
  stored. No raw exception payloads leave the CLI.

The deterministic JSON status values are confirmed-candidate, already-correct,
ambiguous, no-capture, retryable and stale/human-edit. Already-correct is the
required no-op result for a previously corrected control **only once all
retrieved evidence agrees**. A changed human-edited time is never a candidate.
Review all classifications and coverage by source host/year/zone before
estimating yield. An archive miss or retryable is not a resolved queue issue.

The offline fixtures cover ten verified pilot clock windows with synthetic
identity and hard-coded expected UTC bounds; they do not claim a fresh replay
of real controls. Actual source coverage remains to be measured using the
approved private manifest.
