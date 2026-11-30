-- Review autonomy, geography: archive content-free placeholder city shells (owner decision 2026-11-30).
--
-- city_quality_profile raises CITY_LIFECYCLE_UNRESOLVED for every row with a tmp- slug or
-- shell_status 'placeholder', and the code only clears when the row gets a real identity
-- or is archived. Measured: 286 such shells, all in site search; 226 have no venues,
-- events or hotels and exist only because a person's birthplace pointed there
-- ('Präfektur Ibaraki', 'Loch Lomond', 'Wattenscheid'). ~185 of them sat in "Needs you".
--
-- run_review_autonomy_geo_nonplace now also archives those 226 through the existing
-- reversible archive_city_as_nonplace (hidden from search and the city list; person
-- birthplace links and text stay; unarchive_city restores). Shells with venues, events
-- or hotels are untouched.
set local lock_timeout='5s';

create or replace function api_private.run_review_autonomy_geo_nonplace(p_batch integer default 100, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_nonplace integer := 0; v_shell integer := 0; v_res jsonb; r record;
begin
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;
 for r in select c.id, c.name,
   (c.field_provenance->'city_place_audit'->>'status' = 'non_city') as is_nonplace
  from public.cities c
  where c.duplicate_of_id is null
   and coalesce(c.shell_status,'') not in ('ghost','merged')
   and coalesce(c.enrichment_status#>>'{disposition,state}','') <> 'not_a_city'
   and (c.field_provenance->'city_place_audit'->>'status' = 'non_city'
        or ((c.slug like 'tmp-%' or c.shell_status = 'placeholder') and not coalesce(c.seo_indexable,false)))
   and not exists(select 1 from public.venues v where v.city_id=c.id)
   and not exists(select 1 from public.events e where e.city_id=c.id)
   and not exists(select 1 from public.hotels h where h.city_id=c.id)
   and (c.field_provenance->'city_place_audit'->>'status' is distinct from 'non_city'
        or not exists(select 1 from public.personalities p where p.city_id=c.id or p.death_city_id=c.id))
  order by c.id limit greatest(0, least(500, coalesce(p_batch,0)))
 loop
  if r.is_nonplace then v_nonplace := v_nonplace+1; else v_shell := v_shell+1; end if;
  if not p_dry_run then
   v_res := api_private.archive_city_as_nonplace(r.id,
    case when r.is_nonplace then 'auto-autonomy:v1 explicit non-city classification and no linked content'
         else 'auto-autonomy:v1 placeholder shell with no venues, events or hotels (birthplace-only); archived by owner decision 2026-11-30' end,
    jsonb_build_object('source', case when r.is_nonplace then 'city_place_audit' else 'placeholder_shell' end));
   if coalesce((v_res->>'ok')::boolean,false) then
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('city',r.id,case when r.is_nonplace then 'autonomy_city_nonplace_archived' else 'autonomy_city_shell_archived' end,
     jsonb_build_object('name',r.name),v_res);
   elsif r.is_nonplace then v_nonplace := v_nonplace-1; else v_shell := v_shell-1; end if;
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'nonplace_archived',v_nonplace,'shell_archived',v_shell);
end $fn$;

revoke all on function api_private.run_review_autonomy_geo_nonplace(integer,boolean) from public, anon, authenticated;
grant execute on function api_private.run_review_autonomy_geo_nonplace(integer,boolean) to service_role;

select cron.schedule('review_autonomy_geo_nonplace', '7,37 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy_geo_nonplace(150,false);');

do $verify$ begin
 if (api_private.run_review_autonomy_geo_nonplace(5, true)->>'dry_run')::boolean is not true then
  raise exception 'geo nonplace dry run failed'; end if;
end $verify$;
