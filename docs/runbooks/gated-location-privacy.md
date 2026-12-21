# Gated location privacy

New safety-gated events, venues and organizations store their linked city centroid or an empty point. Street-level address fields and location metadata are cleared before writes. CMS exports suppress precise location fields.

Existing rows with precise location data remain untouched. Client reads suppress these rows until a reviewed cleanup can make them safe to show. Unrelated edits leave stored legacy locations alone.

Keep historical cleanup paused. Use the migration's preview RPC with a service role to review record IDs and fingerprints without reading addresses. Handle the resulting report as internal data.
