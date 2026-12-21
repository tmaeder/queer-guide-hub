# Canonical places

[GeoNames cities1000](https://download.geonames.org/export/dump/cities1000.zip) is
CC BY 4.0. Existing city UUIDs remain the directory identity and autocomplete keys.

```sh
python3 scripts/data-quality/seed-geonames-places.py cities1000.zip --alternate-names alternateNamesV2.zip --report geonames-preview.csv
```

Use the [GeoNames alternate names dump](https://download.geonames.org/export/dump/alternateNamesV2.zip)
to include preferred English names where available. Localized aliases still
come from the cities dump.

After reviewing the CSV, use `--apply` with a configured `psql` connection to
upsert the reference catalogue. For Supabase REST, use `--apply-supabase` with
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the environment. Batches upsert
by GeoNames ID and can be rerun after interruption. Content rows are untouched by seeding.

Export `public.preview_city_geonames(p_after, p_limit)` to CSV by city UUID.
Review ties and fuzzy suggestions before calling
`public.bind_city_geonames(city_id, expected_name, geonames_id, true)`.
It rechecks name and country. Content saves retain `city_raw` and acquire the
reference ID from their city. Export `public.preview_canonical_content_cities(table, after_id, limit)`
for review. Use the cursor row to advance and omit it from the CSV. Apply reviewed entries with
`public.apply_canonical_content_city(table, record_id, previous_city_id, city_id, true)`.
