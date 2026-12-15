# Trips & Tours SQL checks

Run against an empty disposable PostgreSQL 17 database as its owner:

```sh
psql -v ON_ERROR_STOP=1 -f tests/sql/tours/fixture.sql \
  -f supabase/migrations/99991797340782_trips_tours_schema.sql \
  -f supabase/migrations/99991797340783_trips_tours.sql \
  -f supabase/migrations/99991797344613_trips_tours_presentation_schema.sql \
  -f supabase/migrations/99991797344614_trips_tours_presentation.sql \
  -f supabase/migrations/99991797346753_trips_tours_localized_search.sql \
  -f tests/sql/tours/assertions.sql
```

Fixture provides a minimal events schema and one existing cruise. Assertions cover
822 imported source records, precise dates, native event reuse, package versus
sailing dates, filters, pagination, anonymous access and admin-only writes.

Presentation assertions cover sourced photos for all listings, normalized English titles, translation targets, and permitted translation fields.
