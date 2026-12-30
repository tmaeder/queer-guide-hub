-- The map and page readers share this selector. Previously the same URL-less
-- rows stayed at the front forever because a skipped probe emits no signal.
-- Rotate independently of success. Reserve every fifth slot for map-only rows.
create or replace function public.venues_due_for_existence_check(p_limit integer default 50)
returns table(id uuid, website text, latitude numeric, longitude numeric, check_reason text)
language sql stable security definer set search_path='' as $$
  with pool as (
    select v.id, v.website ~* '^https?://[^[:space:]]+$' is true as web
    from public.venues v
    where v.duplicate_of_id is null and v.closed_at is null
      and v.review_status='approved' and v.closure_status in ('open','unknown')
      and (v.website ~* '^https?://[^[:space:]]+$' or (v.latitude is not null and v.longitude is not null))
  ), ranked as (
    select id,web,row_number() over(partition by web order by id)-1 as pos,
           count(*) over(partition by web) as n
    from pool
  ), rotated as (
    select id,web,mod(pos + n - mod(
      case when web then floor(extract(epoch from (now()-timestamptz '2026-12-30 UTC'))/1800)::bigint * 7
           else (current_date-date '2026-12-30')::bigint * 8 end,n),n) as slot
    from ranked
  ), batch as (
    select id,web,case when web then slot + slot/4 else 5*slot+4 end as priority
    from rotated order by priority limit greatest(1,least(p_limit,1000))
  )
  select v.id,case when b.web then v.website end,v.latitude,v.longitude,
         case when b.web then 'website_rotation' else 'map_rotation' end
  from batch b join public.venues v on v.id=b.id order by b.priority
$$;

-- The shared runtime job processes only four records every three hours.
-- Add deterministic page reads without spending additional LLM budget.
-- Eight slots = seven sites and one map-only row per half hour.
insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
values ('directory_page_rotation','Venue closure page checks',
 'Rotate venue websites for closure text and structured status. No LLM calls.',
 'system',true,'{"type":"schedule"}','[]',
 jsonb_build_object('type','cron','jobname','directory_page_rotation',
 'command',$cmd$select public.job_enqueue_automation('directory_page_rotation')$cmd$,
 'job','{"kind":"invoke_function","function":"existence-deep-probe","timeout_ms":180000,
 "body":{"entity_type":"venue","batch_limit":8,"llm_daily_cap":0}}'::jsonb),
 '8,38 * * * *','active')
on conflict(slug) do nothing;

select cron.schedule(slug,schedule,action->>'command') from public.admin_automations
where slug='directory_page_rotation' and enabled;
