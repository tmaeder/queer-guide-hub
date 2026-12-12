-- Atomic merge for machine translations into <table>.<field>_i18n.
--
-- THE RACE. applySuggestion's 'translation' case (supabase/functions/_shared/ai-suggestions.ts)
-- read the whole *_i18n object, set one locale in JavaScript, and wrote the whole object back.
-- run_i18n_translation_dispatch fires up to five translate-i18n-batch calls every two minutes,
-- one locale each, and they pick the same oldest rows, so two locales for one row routinely
-- land within a second of each other and the later write erases the earlier locale. Measured
-- 2026-12-12 on cities.name_i18n: 268 of 1,194 writes in six hours (22%) dropped a locale
-- already present (e.g. city 021fdfde: `it` written at 12:14:15.9, gone at 12:14:16.4 when `ar`
-- was written). The dropped locale is then retranslated, so the same cities are written ~2.3
-- times a day (9,661 distinct cities in 10 days), each write bumping updated_at and re-opening
-- the row for the nightly city recomputes (99991797065366).
--
-- THE FIX. merge_i18n_translation does the merge in ONE UPDATE:
--   <col> = <col> || jsonb_build_object(locale, value)
-- so concurrent locales serialize on the row lock and none is lost. A write whose value is
-- already there is skipped (no row update, no updated_at bump, no trigger fan-out).
--
-- updated_at is still bumped on a real change, as before: a new translation is new public
-- content. With the race gone each row is written once per locale instead of indefinitely.
--
-- ALLOWLIST. The (table, field) pairs mirror TRANSLATION_FIELDS in ai-suggestions.ts and are
-- drift-tested (src/lib/__tests__/i18nTranslationAtomicMerge.test.ts). All 19 were checked on
-- prod: a jsonb <field>_i18n column, a uuid id and an updated_at column. Table and column names
-- reach the dynamic SQL only after matching the allowlist, through format('%I').
--
-- SECURITY INVOKER, service_role only. Both callers (translate-i18n-batch and the
-- search-intelligence approve route) use the service-role client.

create or replace function public.merge_i18n_translation(
  p_table  text,
  p_id     uuid,
  p_field  text,
  p_locale text,
  p_value  text
)
returns text
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_col text;
  v_n   int;
begin
  if not exists (
    select 1
      from (values
        ('unified_tags', 'name'), ('unified_tags', 'description'),
        ('venues', 'name'), ('venues', 'description'),
        ('personalities', 'name'), ('personalities', 'description'),
        ('queer_villages', 'name'), ('queer_villages', 'description'),
        ('hotels', 'name'), ('hotels', 'description'),
        ('cities', 'name'), ('cities', 'description'),
        ('countries', 'name'), ('countries', 'description'),
        ('events', 'title'), ('events', 'description'),
        ('news_articles', 'title'),
        ('marketplace_listings', 'title'), ('marketplace_listings', 'description')
      ) as a(tbl, fld)
     where a.tbl = p_table and a.fld = p_field
  ) then
    raise exception 'merge_i18n_translation: % does not support i18n field %', p_table, p_field
      using errcode = '22023';
  end if;

  if p_locale is null or p_locale !~ '^[a-z]{2}(-[A-Za-z]{2,4})?$' then
    raise exception 'merge_i18n_translation: invalid locale %', coalesce(p_locale, '<null>')
      using errcode = '22023';
  end if;

  if p_id is null or p_value is null then
    raise exception 'merge_i18n_translation: id and value are required' using errcode = '22023';
  end if;

  v_col := p_field || '_i18n';

  -- A non-object value in the column is not a translation map; start from an empty one.
  execute format(
    'update public.%1$I
        set %2$I = case when jsonb_typeof(%2$I) = ''object'' then %2$I else ''{}''::jsonb end
                   || jsonb_build_object($1::text, $2::text),
            updated_at = now()
      where id = $3
        and (%2$I ->> $1) is distinct from $2',
    p_table, v_col)
  using p_locale, p_value, p_id;
  get diagnostics v_n = row_count;

  if v_n = 1 then
    return 'applied';
  end if;

  execute format('select count(*) from public.%I where id = $1', p_table) into v_n using p_id;
  return case when v_n = 1 then 'unchanged' else 'not_found' end;
end
$fn$;

comment on function public.merge_i18n_translation(text, uuid, text, text, text) is
  'Atomically sets one locale in <table>.<field>_i18n (99991797067018). Returns applied, '
  'unchanged or not_found. Replaces the read-merge-write in applySuggestion, which lost '
  'locales when two translations of one row landed together.';

revoke all on function public.merge_i18n_translation(text, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.merge_i18n_translation(text, uuid, text, text, text)
  to service_role;

do $verify$
begin
  if has_function_privilege('anon', 'public.merge_i18n_translation(text, uuid, text, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.merge_i18n_translation(text, uuid, text, text, text)', 'execute') then
    raise exception 'merge_i18n_translation is executable by anon/authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.merge_i18n_translation(text, uuid, text, text, text)', 'execute') then
    raise exception 'merge_i18n_translation is not executable by service_role';
  end if;
end
$verify$;
