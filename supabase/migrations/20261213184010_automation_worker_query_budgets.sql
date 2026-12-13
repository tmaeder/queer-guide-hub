-- Background work has bounded per-function budgets, separate from interactive
-- PostgREST's 8-second default. Keep service-role-only work lists private.
create or replace function public.marketplace_rescore_candidates(
 p_limit integer default 50,p_before timestamptz default null,p_include_inactive boolean default false)
returns setof public.marketplace_listings language sql stable
set search_path='' set statement_timeout='45s' set plan_cache_mode='force_custom_plan' as $$
 select m.* from public.marketplace_listings m
 where m.duplicate_of_id is null and m.title is not null
   and (p_include_inactive or m.status='active')
   and (p_before is null or m.classified_at is null or m.classified_at<p_before)
 order by m.classified_at asc nulls first,m.id
 limit greatest(1,least(coalesce(p_limit,50),1000));
$$;
revoke all on function public.marketplace_rescore_candidates(integer,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.marketplace_rescore_candidates(integer,timestamptz,boolean) to service_role;

create or replace function public.cities_due_for_image_backfill(p_limit integer default 25,p_country uuid default null)
returns setof public.cities language sql stable
set search_path='' set statement_timeout='45s' set plan_cache_mode='force_custom_plan' as $$
 select c.* from public.cities c
 where c.duplicate_of_id is null and c.shell_status not in ('ghost','merged','placeholder')
   and c.seo_indexable and (p_country is null or c.country_id=p_country)
   and ((c.image_url is null and c.curated_image_url is null) or c.image_flagged
     or c.enrichment_status->'city_image_backfill'->>'shared_cover'='true')
 order by c.image_flagged desc,c.enrichment_status->'city_image_backfill'->>'at' asc nulls first,c.population desc
 limit greatest(1,least(coalesce(p_limit,25),100));
$$;
revoke all on function public.cities_due_for_image_backfill(integer,uuid) from public,anon,authenticated;
grant execute on function public.cities_due_for_image_backfill(integer,uuid) to service_role;

alter function public.cities_due_for_refresh(integer,text) set statement_timeout='30s';
alter function public.get_city_factual_snapshots(uuid[]) set statement_timeout='30s';
alter function public.marketplace_due_for_existence_check(integer) set statement_timeout='45s';
alter function public.marketplace_claim_image_assets(integer) set statement_timeout='30s';
alter function public.claim_event_image_quality_candidates(uuid,integer) set statement_timeout='30s';
alter function public.outxout_finish_work(uuid,uuid,bigint,jsonb,jsonb,text) set statement_timeout='30s';
alter function public.outxout_add_work(uuid,uuid,jsonb) set statement_timeout='30s';

notify pgrst,'reload schema';
