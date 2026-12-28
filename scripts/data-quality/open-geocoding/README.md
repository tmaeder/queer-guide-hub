# Open data batch geocoding

Scheduled GitHub Actions replaces retired Photon batch geocoding. DuckDB reads
official Overture Addresses releases in one projected pass and joins target keys.
No geocoder account, API key, public Nominatim or Photon endpoint is used.

Run `npm ci --ignore-scripts` and `npm test` here. Set `SUPABASE_ACCESS_TOKEN`
to a project-authorized Management API token. `node run.mjs` runs read-only;
`--apply` writes the dry-run report before atomic, fingerprint-checked updates.
`--limit 500` bounds selection; `SUPABASE_PROJECT_REF` overrides the default project.

Only current public, nonduplicate, nongated records in low-risk locations with
canonical city and country links qualify. Archived and past events stay out.
Approved venues precede upcoming events, followed by remaining eligible records.
Street, house number and country must match exactly after limited Unicode and
street-suffix normalization. Existing postcode must agree; absent postcode needs
a verified nearby city and matching locality. Separated same-address points,
conflicting coordinates, unknown licenses and unparseable addresses remain held.
Existing values are never overwritten, with one exception: an event's coordinates
that are only its city's midpoint (`derived:city_centroid`, value unchanged) are
replaced by the verified address point. City centroids otherwise only provide
context; coordinates always come from actual address points.

Accepted source licenses: CC0-1.0, CC-BY-4.0, CC-BY-3.0 and ODC-PDDL-1.0.
Two sources are accepted by name because their own terms allow this use
(read 2026-12-28):

- `ch/countrywide`, Federal Office of Topography swisstopo:
  [free use, including commercial; crediting swisstopo is mandatory](https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste).
- National Address Database, U.S. Department of Transportation:
  [reuse "without limitation or restriction", but not as a mailing list; provided "as is", users indemnify USDOT](https://www.transportation.gov/mission/open/gis/national-address-database/national-address-database-nad-disclaimer).

Both are credited on every map (`src/config/mapStyle.ts`) and on `/about`. Do not
remove the swisstopo credit while its points are in use. Every other source stays
held as `license_not_accepted`; the run log counts held points by dataset and license.
Applied audits preserve release, address ID, source dataset and license, plus
[Overture attribution](https://docs.overturemaps.org/attribution/). Address IDs
are release-specific, not stable GERS identifiers. Coverage varies by country.
Same-release terminal decisions stay held until source fingerprint changes.

Reports contain IDs, fingerprints, decisions and hashes only. Source addresses
and points stay in memory; workflows never upload or cache them. Local `--input`
supports private offline validation and cannot apply writes. `--points-output`
writes a private diagnostic candidate file. Do not publish either file.

Provider failures leave jobs untouched. HTTP retries are disabled; 403/429 never
trigger alternate endpoints. Unknown database write outcomes stop processing:
reconcile source, queue and audit before rerun. Database guards remain active;
any change to an approved point rolls back the transaction. Legacy edge worker
stays paused while this scheduled runner uses the existing fill-only function.
