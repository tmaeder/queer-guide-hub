-- Recovered from production schema_migrations; already applied at this version.
-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- The existing alias-shadow guard performs a case-insensitive lookup on each write.
-- Preserve that guard and index its exact predicate.
select set_config('app.actor','editorial:kinktionary-publication-performance-20261215',true);
create index if not exists tag_aliases_alias_slug_lower_idx on public.tag_aliases(lower(alias_slug));
;

