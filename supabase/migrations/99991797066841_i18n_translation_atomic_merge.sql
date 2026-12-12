-- Atomic merge of one locale into <table>.<field>_i18n.
--
-- WHY: applySuggestion('translation') in supabase/functions/_shared/ai-suggestions.ts
-- read the whole <field>_i18n object, merged one key in JS and wrote the whole
-- object back. translate-i18n-batch runs one locale per call and several locales
-- run at the same time, so two writes for the same row raced and the later one
-- dropped the earlier one's key. Measured on prod content_revisions, 2026-12-11,
-- city 021fdfde-59ab-4c80-842e-931c3671057f: a write adding `ar` dropped the `it`
-- key written 0.5 s earlier. The dropped locale is then retranslated, which is why
-- name_i18n-only revisions ran at ~4,400/day over ~1,900 cities/day (~2.3 writes
-- per city per day).
--
-- FIX: the merge happens inside one UPDATE, `col || jsonb_build_object(locale,
-- value)`. Row locking serializes concurrent UPDATEs on one row, and each one
-- re-reads the committed value before applying its `||`, so both keys survive.
--
-- updated_at IS NOT TOUCHED. Each translation used to bump it, and three readers
-- treat updated_at as "the content changed":
--   * run_city_completeness_recompute / run_city_trust_recompute select
--     `updated_at > last_verified_at` (99991797065366), and the bumps pushed that
--     scope from ~4k to ~16k rows;
--   * the embedding drain (embedding_candidates) re-embeds rows whose updated_at
--     moved, and no embedding text reads an _i18n column;
--   * translate-i18n-batch orders its own work list by updated_at, but it filters
--     on `<col>->>locale IS NULL` first, so not bumping changes nothing there.
-- No BEFORE trigger on these ten tables sets NEW.updated_at (checked on prod), so
-- leaving it out of the SET really leaves it alone. content_revisions still
-- records the change (the i18n column is in the delta).
--
-- The table/field whitelist mirrors TRANSLATION_FIELDS in ai-suggestions.ts.
-- The table and column names are interpolated with %I only after the whitelist
-- check, so no caller-supplied identifier reaches the SQL unchecked.
--
-- SECURITY INVOKER: every caller (translate-i18n-batch, search-intelligence,
-- tag-enrichment-sweep) uses the service-role client, which already has the
-- privileges. EXECUTE is granted to service_role only.

create or replace function public.apply_i18n_translation(
  p_table  text,
  p_id     uuid,
  p_field  text,
  p_locale text,
  p_value  text
) returns boolean
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_allowed constant jsonb := '{
    "unified_tags":         ["name", "description"],
    "venues":               ["name", "description"],
    "personalities":        ["name", "description"],
    "queer_villages":       ["name", "description"],
    "hotels":               ["name", "description"],
    "cities":               ["name", "description"],
    "countries":            ["name", "description"],
    "events":               ["title", "description"],
    "news_articles":        ["title"],
    "marketplace_listings": ["title", "description"]
  }'::jsonb;
  v_col  text;
  v_rows int;
begin
  if p_table is null or p_field is null
     or not coalesce(v_allowed -> p_table ? p_field, false) then
    raise exception 'apply_i18n_translation: % does not support i18n field %', p_table, p_field
      using errcode = '22023';
  end if;
  if p_id is null or p_locale is null or btrim(p_locale) = '' or p_value is null then
    raise exception 'apply_i18n_translation: id, locale and value are required'
      using errcode = '22023';
  end if;

  v_col := p_field || '_i18n';

  -- A non-object value (NULL, a scalar, an array) is replaced by an object:
  -- `array || object` appends rather than merges.
  execute format(
    'update public.%I
        set %I = case when jsonb_typeof(%I) = ''object'' then %I else ''{}''::jsonb end
                 || jsonb_build_object($1::text, $2::text)
      where id = $3',
    p_table, v_col, v_col, v_col
  ) using p_locale, p_value, p_id;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'apply_i18n_translation: no % row with id %', p_table, p_id
      using errcode = 'P0002';
  end if;
  return true;
end
$fn$;

revoke all on function public.apply_i18n_translation(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.apply_i18n_translation(text, uuid, text, text, text) to service_role;

comment on function public.apply_i18n_translation(text, uuid, text, text, text) is
  'Atomically sets one locale in <table>.<field>_i18n (jsonb ||). Does not bump updated_at. '
  'Called by applySuggestion(''translation'') in supabase/functions/_shared/ai-suggestions.ts.';

do $verify$
declare
  -- Comments stripped first: pg_get_functiondef() returns them too.
  v_def text := regexp_replace(
    pg_get_functiondef('public.apply_i18n_translation(text, uuid, text, text, text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('updated_at' in substring(v_def from position('execute format' in v_def))) > 0 then
    raise exception 'apply_i18n_translation must not set updated_at';
  end if;
  if has_function_privilege('anon', 'public.apply_i18n_translation(text, uuid, text, text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.apply_i18n_translation(text, uuid, text, text, text)', 'EXECUTE') then
    raise exception 'apply_i18n_translation must not be executable by anon or authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.apply_i18n_translation(text, uuid, text, text, text)', 'EXECUTE') then
    raise exception 'apply_i18n_translation must be executable by service_role';
  end if;
end
$verify$;
