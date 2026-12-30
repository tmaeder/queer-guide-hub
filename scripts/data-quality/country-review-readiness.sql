-- Read-only validation report for the three subjective Countries review queues.
-- Run against a linked project with:
--   supabase db query --linked --output json \
--     -f scripts/data-quality/country-review-readiness.sql

with pending_translations as materialized (
  select
    s.*,
    c.description,
    encode(extensions.digest(coalesce(c.description, ''), 'sha256'), 'hex') as live_source_hash
  from public.ai_suggestions s
  join public.countries c on c.id = s.entity_id
  where s.entity_type = 'countries'
    and s.suggestion_type = 'translation'
    and s.status = 'pending'
),
pending_editorial as materialized (
  select d.*
  from public.editorial_drafts d
  where d.entity_type = 'country'
    and d.status = 'pending'
),
pending_images as materialized (
  select s.*, c.image_metadata
  from public.ai_suggestions s
  join public.countries c on c.id = s.entity_id
  where s.entity_type = 'country'
    and s.suggestion_type = 'image_replacement'
    and s.status = 'pending'
)
select jsonb_build_object(
  'generated_at', now(),
  'translations', jsonb_build_object(
    'total', (select count(*) from pending_translations),
    'locales', coalesce((
      select jsonb_object_agg(locale, count order by locale)
      from (
        select locale, count(*) as count
        from pending_translations
        group by locale
      ) counts
    ), '{}'::jsonb),
    'stale_source', (select count(*) from pending_translations
      where current_value->>'source_hash' is distinct from live_source_hash),
    'empty_value', (select count(*) from pending_translations
      where nullif(btrim(proposed_value->>'value'), '') is null),
    'wrong_field', (select count(*) from pending_translations
      where proposed_value->>'field' is distinct from 'description'),
    'unchanged', (select count(*) from pending_translations
      where lower(btrim(proposed_value->>'value')) = lower(btrim(current_value->>'value'))),
    'html_residue', (select count(*) from pending_translations
      where proposed_value->>'value' ~ '&(#?[0-9A-Za-z]+);|<[^>]+>'),
    'duplicate_tuple', (select coalesce(sum(count - 1), 0) from (
      select count(*) as count
      from pending_translations
      group by entity_id, locale
      having count(*) > 1
    ) duplicates)
  ),
  'editorial', jsonb_build_object(
    'total', (select count(*) from pending_editorial),
    'missing_citations', (select count(*) from pending_editorial
      where jsonb_typeof(citations) <> 'array' or jsonb_array_length(citations) = 0),
    'missing_source_hash', (select count(*) from pending_editorial
      where nullif(source_hash, '') is null),
    'empty_hook', (select count(*) from pending_editorial
      where nullif(btrim(draft_hook), '') is null),
    'empty_long', (select count(*) from pending_editorial
      where nullif(btrim(draft_long), '') is null),
    'hook_over_120', (select count(*) from pending_editorial
      where char_length(draft_hook) > 120),
    'invalid_sentence_count', (select count(*) from pending_editorial d
      where (select count(*) from regexp_matches(btrim(d.draft_long), '[.!?]+([[:space:]]+|$)', 'g'))
        not between 3 and 5),
    'banned_word', (select count(*) from pending_editorial
      where lower(coalesce(draft_hook, '') || ' ' || coalesce(draft_long, ''))
        ~ '\m(discover|explore|unlock|curated|journey|amazing|tailored|personalized|vibrant|charming|hidden gem|must-see)\M'),
    'second_person', (select count(*) from pending_editorial
      where lower(coalesce(draft_hook, '') || ' ' || coalesce(draft_long, ''))
        ~ '\m(you|your|yours)\M'),
    'generic_citations_only', (select count(*) from pending_editorial d
      where not exists (
        select 1
        from jsonb_array_elements(d.citations) citation
        where citation->>'url' not in (
          'https://database.ilga.org/',
          'https://github.com/mledoze/countries'
        )
      ))
  ),
  'images', jsonb_build_object(
    'total', (select count(*) from pending_images),
    'actions', coalesce((
      select jsonb_object_agg(action, count order by action)
      from (
        select proposed_value->>'action' as action, count(*) as count
        from pending_images
        group by proposed_value->>'action'
      ) counts
    ), '{}'::jsonb),
    'missing_local', (select count(*) from pending_images
      where coalesce((image_metadata->>'stored_locally')::boolean, false) = false),
    'missing_license', (select count(*) from pending_images
      where nullif(image_metadata->>'license', '') is null),
    'missing_source', (select count(*) from pending_images
      where nullif(image_metadata->>'source', '') is null)
  )
) as country_review_readiness;
