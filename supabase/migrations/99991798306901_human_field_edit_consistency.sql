-- A person's correction in the inline or CMS editor used to change one column and nothing else.
-- The machine translations of the old text stayed online (nine on one city profile), and
-- field_provenance kept naming the replaced source, so later jobs still treated the value as their own.
--
-- This trigger does the dependent writes in the same statement as the edit, for every editor that
-- writes the table directly. It runs only for direct writes by a signed-in account: jobs use
-- service_role, and SECURITY DEFINER functions run as their owner and record their own source.
--
--  * A changed name/title/description drops its machine translations, unless the same edit also
--    changed them. The translation job then fills them again from the new text.
--  * Provenance of a changed field says a person set it, unless the same edit wrote provenance.
--    The replaced source stays under "replaced"; its candidates are dropped, because corroboration
--    would otherwise fuse the corrected value away again.
-- The earlier text, translations and provenance stay in content_revisions.

create or replace function api_private.sync_human_field_edit() returns trigger
language plpgsql set search_path='' as $fn$
declare o jsonb:=to_jsonb(old); n jsonb:=to_jsonb(new); patch jsonb:='{}'; prov jsonb; f text; v_column text;
begin
 foreach f in array array['name','title','description'] loop
  if n ? f and n ? (f||'_i18n') and n->f is distinct from o->f
   and n->(f||'_i18n') is not distinct from o->(f||'_i18n') and jsonb_typeof(n->(f||'_i18n'))='object' then
   patch:=patch||jsonb_build_object(f||'_i18n','{}'::jsonb);
  end if;
 end loop;
 if n ? 'field_provenance' and n->'field_provenance' is not distinct from o->'field_provenance' then
  prov:=case when jsonb_typeof(n->'field_provenance')='object' then n->'field_provenance' else '{}'::jsonb end;
  for f in select k from jsonb_object_keys(prov) k union select unnest(array['name','title','description']) loop
   -- Coordinates are recorded under one key for two columns.
   v_column:=case when f='coords' then 'latitude' else f end;
   if not n ? v_column or v_column='field_provenance' then continue;end if;
   if n->v_column is not distinct from o->v_column and not (f='coords' and n->'longitude' is distinct from o->'longitude') then continue;end if;
   prov:=prov||jsonb_build_object(f,jsonb_strip_nulls(jsonb_build_object('source','manual','actor_kind','human',
    'sources',jsonb_build_array('manual'),'edited_by',auth.uid(),'edited_at',now(),
    'replaced',case when jsonb_typeof(prov->f)='object' then jsonb_strip_nulls(jsonb_build_object(
     'source',prov->f->'source','source_url',prov->f->'source_url','source_urls',prov->f->'source_urls')) end)));
  end loop;
  if prov is distinct from coalesce(n->'field_provenance','{}') then patch:=patch||jsonb_build_object('field_provenance',prov);end if;
 end if;
 if patch<>'{}'::jsonb then new:=jsonb_populate_record(new,patch);end if;
 return new;
end $fn$;
revoke all on function api_private.sync_human_field_edit() from public,anon,authenticated;

do $attach$
declare t text;
begin
 foreach t in array array['cities','countries','venues','events','hotels','queer_villages','personalities',
  'marketplace_listings','unified_tags','news_articles','tour_departures'] loop
  if to_regclass('public.'||t) is null then continue;end if;
  -- "or replace" instead of a drop: a drop would block readers of eleven live tables.
  execute format('create or replace trigger zzzy_human_field_edit before update on public.%I for each row
   when (current_user=''authenticated'') execute function api_private.sync_human_field_edit()',t);
 end loop;
 if not exists(select 1 from pg_trigger where tgrelid='public.cities'::regclass and tgname='zzzy_human_field_edit' and tgenabled='O') then
  raise exception 'The edit trigger is missing on cities';end if;
end $attach$;
