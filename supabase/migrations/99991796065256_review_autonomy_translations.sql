-- Review autonomy: approved translations that never landed.
--
-- Measured 2026-11-30: 704 translation suggestions are status='approved' with
-- review_notes 'auto-apply failed', and ~280 of them sit in the admin review queue.
--   565  "human_reviewed tag … cannot be modified by system:trigger": the applier
--        (_shared/ai-suggestions.ts) writes <field>_i18n over PostgREST and cannot
--        declare an actor, so log_unified_tag_change refuses ANY change to a
--        human-reviewed tag, even one that only adds a missing locale slot.
--   139  statement timeouts on news/marketplace titles.
--
-- 1. log_unified_tag_change now ignores a <field>_i18n change that only ADDS
--    locale slots (old object is contained in the new one). Rewriting an existing
--    slot, English included, still needs a declared actor exactly as before.
-- 2. One-shot: apply the stuck approved translations where the slot is still empty;
--    mark the rest superseded (slot already filled by someone else). Each write runs
--    in its own sub-transaction: on some human-reviewed tags ANY write makes another
--    BEFORE gate re-derive publication_role / seo_indexable, the guard still refuses
--    that, and those suggestions are left untouched.
set local lock_timeout='5s';

create or replace function public.tag_curated_change(o jsonb, n jsonb) returns boolean
language sql immutable set search_path='' as $fn$
 select (o - x.k) is distinct from (n - x.k)
 from (select coalesce(array_agg(e.key), '{}'::text[]) k from jsonb_each(n) e
       where e.key like '%\_i18n' and jsonb_typeof(e.value)='object'
         and coalesce(o->e.key, '{}'::jsonb) <@ e.value) x
$fn$;

do $patch$
declare s text; v_from text := 'AND (to_jsonb(NEW) - v_derived) IS DISTINCT FROM (to_jsonb(OLD) - v_derived) THEN';
 v_to text := 'AND public.tag_curated_change(to_jsonb(OLD) - v_derived, to_jsonb(NEW) - v_derived) THEN';
begin
 s := pg_get_functiondef('public.log_unified_tag_change()'::regprocedure);
 if (length(s)-length(replace(s, v_from, '')))/length(v_from) <> 1 then
  raise exception 'log_unified_tag_change anchor changed; re-derive this patch';
 end if;
 execute replace(s, v_from, v_to);
end $patch$;

do $apply$
declare r record; v_col text; v_taken boolean; v_applied int := 0; v_superseded int := 0; v_refused int := 0;
begin
 for r in select s.* from public.ai_suggestions s
  where s.suggestion_type='translation' and s.status='approved' and s.review_notes like 'auto-apply failed%'
   and s.entity_type in ('unified_tags','news_articles','marketplace_listings')
   and s.locale ~ '^[a-z]{2}(-[A-Z]{2})?$'
   and s.proposed_value->>'field' in ('name','title','description')
   and jsonb_typeof(s.proposed_value->'value')='string'
  order by s.created_at
 loop
  v_col := (r.proposed_value->>'field')||'_i18n';
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name=r.entity_type and column_name=v_col) then
   continue; end if;
  execute format('select coalesce(%I, ''{}''::jsonb) ? $2 from public.%I where id=$1', v_col, r.entity_type)
   into v_taken using r.entity_id, r.locale;
  if v_taken is null then continue; end if;
  if v_taken then
   update public.ai_suggestions set status='superseded', updated_at=now(),
    review_notes='auto-autonomy:v1 locale slot already filled; translation not applied'
   where id=r.id;
   v_superseded := v_superseded+1;
  else
   begin
    execute format('update public.%I set %I = coalesce(%I, ''{}''::jsonb) || jsonb_build_object($2, $3::text) where id=$1',
     r.entity_type, v_col, v_col) using r.entity_id, r.locale, r.proposed_value->>'value';
    update public.ai_suggestions set status='applied', applied_at=now(), updated_at=now(),
     review_notes='auto-autonomy:v1 applied after guard fix (slot was empty)'
    where id=r.id;
    v_applied := v_applied+1;
   exception when others then
    -- A write that would also change curated state (another BEFORE gate re-deriving
    -- publication_role or indexing on any write) is still refused; leave it as is.
    v_refused := v_refused+1;
   end;
  end if;
 end loop;
 raise notice 'translations applied %, superseded %, refused %', v_applied, v_superseded, v_refused;
end $apply$;

do $verify$ begin
 if public.tag_curated_change('{"name":"A","name_i18n":{"en":"A"}}', '{"name":"A","name_i18n":{"en":"A","de":"B"}}') then
  raise exception 'adding a locale slot still counts as a curated change'; end if;
 if not public.tag_curated_change('{"name_i18n":{"en":"A"}}', '{"name_i18n":{"en":"X","de":"B"}}') then
  raise exception 'rewriting the English slot no longer counts as a curated change'; end if;
 if not public.tag_curated_change('{"name":"A"}', '{"name":"B"}') then
  raise exception 'a name change no longer counts as a curated change'; end if;
 if position('tag_curated_change' in pg_get_functiondef('public.log_unified_tag_change()'::regprocedure)) = 0 then
  raise exception 'log_unified_tag_change was not patched'; end if;
end $verify$;
