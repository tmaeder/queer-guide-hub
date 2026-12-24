-- Logo backlog: queue every org/venue that can have a logo, drain venues and
-- organizations before events, and run 12 jobs per 5 minutes (2026-12-23).
--
-- Measured on prod: 3,340 organizations with a website (or a Facebook/Bluesky
-- link) and no logo had never been queued, because enrich-logos seeds at most
-- its batch per hourly run. 3,273 event jobs were pending ahead of them in a
-- first-in-first-out queue, and logo_quality_repair claimed 4 per 5 minutes.
--
-- 1. Queue the missing organizations and the social-only venues (no website,
--    Facebook or Bluesky link). The social-only venues already in review with a
--    Facebook picture go back to pending: the worker now publishes a social
--    profile picture on its own when the person detector finds nobody, and
--    keeps the rest in review.
-- 2. logo_quality_claim orders event jobs after all other tables at the same
--    attempt count (event logos are the lowest-value surface).
-- 3. logo_quality_repair claims 12 per run (the claim cap is already 12).

insert into public.logo_quality_jobs (entity_table, entity_id, entity_name, expected_url, expected_website, evidence)
select 'organizations', o.id, coalesce(o.name, ''), o.logo_url, o.website, '{}'::jsonb
  from public.organizations o
 where o.duplicate_of_id is null
   and o.logo_url is null
   and o.logo_fetched_at is null
   and (coalesce(o.website, '') <> '' or o.social->>'facebook' is not null or o.social->>'bluesky' is not null)
on conflict (entity_table, entity_id) do nothing;

insert into public.logo_quality_jobs (entity_table, entity_id, entity_name, expected_url, expected_website, evidence)
select 'venues', v.id, coalesce(v.name, ''), v.logo_url, v.website, '{}'::jsonb
  from public.venues v
 where v.duplicate_of_id is null and v.closed_at is null and not v.safety_gated
   and coalesce(v.category, '') not in ('cruising', 'toilet')
   and v.logo_url is null
   and coalesce(v.website, '') = ''
   and (v.social_links->>'facebook' is not null or v.social_links->>'bluesky' is not null)
on conflict (entity_table, entity_id) do nothing;

update public.logo_quality_jobs j
   set status = 'pending', attempts = 0, lease = null, updated_at = now(),
       checked_at = null, candidate_url = null, reason = null
  from public.venues v
 where j.entity_table = 'venues' and j.entity_id = v.id
   and j.status = 'review' and j.reason = 'facebook_page_picture_requires_review'
   and v.logo_url is null;

do $patch$
declare
  v_def text := pg_get_functiondef('public.logo_quality_claim(text,integer)'::regprocedure);
  v_from text := 'order by attempts,updated_at,entity_table,entity_id';
  v_to text := 'order by attempts,(entity_table=''events''),updated_at,entity_table,entity_id';
begin
  if position(v_to in v_def) > 0 then
    raise notice 'logo_quality_claim: events already last';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'logo_quality_claim: anchor % does not occur exactly once', v_from;
  end if;
  execute replace(v_def, v_from, v_to);
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{job,body,batch_size}', '12'::jsonb)
 where slug = 'logo_quality_repair'
   and action #>> '{job,body,batch_size}' is distinct from '12';

do $verify$
begin
  if position('(entity_table=''events'')' in regexp_replace(pg_get_functiondef('public.logo_quality_claim(text,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'logo_quality_claim: events not ordered last';
  end if;
  if exists (select 1 from public.admin_automations where slug = 'logo_quality_repair')
     and not exists (select 1 from public.admin_automations where slug = 'logo_quality_repair' and action #>> '{job,body,batch_size}' = '12') then
    raise exception 'logo_quality_repair: batch not raised';
  end if;
  if exists (select 1 from public.organizations o
              where o.duplicate_of_id is null and o.logo_url is null and o.logo_fetched_at is null
                and coalesce(o.website, '') <> ''
                and not exists (select 1 from public.logo_quality_jobs j where j.entity_table = 'organizations' and j.entity_id = o.id)) then
    raise exception 'logo backlog: an organization with a website is still not queued';
  end if;
end
$verify$;
