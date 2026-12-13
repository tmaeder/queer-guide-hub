-- merge_i18n_translation stops bumping updated_at.
--
-- 99991797071187 made the translation merge atomic and kept `updated_at = now()` on a real
-- change, on the reasoning that a new translation is new public content. Two readers of
-- updated_at say otherwise:
--
--   * embedding_candidates (the workers/ingest drain's work list) marks a row dirty when its
--     updated_at passes its content_embeddings row. The embedding text reads no *_i18n column,
--     so every translation re-embedded the row for nothing. Cities alone took ~4,400
--     translation writes a day before the merge fix, ~2 per city per day after it.
--   * the nightly city recomputes (99991797065366) re-open a row whose updated_at moved.
--
-- translate-i18n-batch picks rows with `<field>_i18n->>locale is null order by updated_at`;
-- a translated row leaves that set through the filter, not through its updated_at.
--
-- None of the 19 tables has a trigger that sets updated_at, so removing the assignment is
-- enough. merge_listing_i18n is unchanged: it touches updated_at only when its caller also
-- rewrites the plain text column (p_touch).
--
-- The live body is patched rather than restated, so anything another migration added to it
-- survives. The anchor must match exactly once.

do $patch$
declare
  v_def text;
  v_new text;
  v_hits int;
begin
  select pg_get_functiondef('public.merge_i18n_translation(text,uuid,text,text,text)'::regprocedure)
    into v_def;

  v_hits := regexp_count(v_def, ',\s*updated_at = now\(\)');
  if v_hits <> 1 then
    raise exception 'merge_i18n_translation: expected one updated_at assignment, found %', v_hits;
  end if;

  v_new := regexp_replace(v_def, ',\s*updated_at = now\(\)', '');
  execute v_new;
end
$patch$;

comment on function public.merge_i18n_translation(text, uuid, text, text, text) is
  'Merges one machine translation into <table>.<field>_i18n in one UPDATE (99991797071187). '
  'Does not touch updated_at: no embedding or recompute reader uses *_i18n (99991797181664).';

-- Prod grants execute to postgres and service_role only. A database rebuilt from the
-- migrations (the Critical paths job) also had a PUBLIC grant, which the check below
-- refuses; revoking it makes a rebuild match prod and changes nothing there.
revoke execute on function public.merge_i18n_translation(text, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.merge_i18n_translation(text, uuid, text, text, text)
  to service_role;

do $verify$
declare
  v_def text;
begin
  select pg_get_functiondef('public.merge_i18n_translation(text,uuid,text,text,text)'::regprocedure)
    into v_def;

  if v_def ~ 'updated_at' then
    raise exception 'merge_i18n_translation still writes updated_at';
  end if;
  if position('|| jsonb_build_object($1::text, $2::text)' in v_def) = 0
     or position('is distinct from $2' in v_def) = 0 then
    raise exception 'merge_i18n_translation lost its merge or its skip-identical guard';
  end if;
  if has_function_privilege('anon', 'public.merge_i18n_translation(text,uuid,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.merge_i18n_translation(text,uuid,text,text,text)', 'execute') then
    raise exception 'merge_i18n_translation is executable by anon or authenticated';
  end if;
end
$verify$;
