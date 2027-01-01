-- Fixed production cohort captured at the first run's reporting cutoff.
create table if not exists api_private.cms_retry_20270101 (
 source_table text not null,source_id uuid not null,original_url text,reason text,outcome text,
 alternative text,checked_at timestamptz,primary key(source_table,source_id)
);
alter table api_private.cms_retry_20270101 enable row level security;
revoke all on api_private.cms_retry_20270101 from public,anon,authenticated;
alter table api_private.cms_retry_20270101 add column alternative_count integer default 0;
create index cms_retry_pending on api_private.cms_retry_20270101(source_id) where checked_at is null;

create function public.cms_web_retry_claim() returns setof jsonb language sql security definer set search_path='' as $$
 with batch as (
  select a.source_table,a.source_id from api_private.cms_retry_20270101 b
  join api_private.cms_relevance a using(source_table,source_id)
  where b.checked_at is null and a.web_due is not null and a.web_revision=a.updated_at and a.score is not null
    and (a.web_lease is null or a.web_due<=now()) and not (a.web_input?'skip')
    and exists(select from public.admin_automations where slug='cms_web_relevance' and enabled and lifecycle_state='active')
    and exists(select from cron.job where jobname='cms_web_relevance' and active)
  order by b.source_id limit 30 for update of a skip locked
 ), claimed as (
  update api_private.cms_relevance a set web_due=now()+interval '4 minutes',web_lease=gen_random_uuid()
  from batch b where a.source_table=b.source_table and a.source_id=b.source_id
  returning a.source_table,a.source_id,a.web_lease,a.web_input
 )
 select a.web_input||jsonb_build_object('lease',a.web_lease,'id',a.source_id,'table',a.source_table,
  'retry',true,'alternatives',array(
    select distinct trim(trailing '.,);]' from u) from (
      select m[1] u from public.events e cross join lateral
        regexp_matches(left(e.description,20000),$re$(https?://[^[:space:]<>"'()]+)$re$,'gi') m
      where a.source_table='events' and e.id=a.source_id and e.is_public and e.review_status='approved'
        and not coalesce(e.safety_gated,false)
      union all
      select s.source_url from public.event_sources s where a.source_table='events' and s.event_id=a.source_id
      union all
      select s.payload#>>'{raw,jsonLd,offers,url}' from public.event_sources s where a.source_table='events' and s.event_id=a.source_id
    ) candidates where u ~* '^https?://' and length(u)<=1800 and u !~* '(gaycities[.]com|archive[.]org|queer[.]guide)'
    order by 1 limit 12
  )) from claimed a
$$;

-- Only write diagnostics for results actually accepted by the standard lease/revision checks.
create function public.cms_web_retry_save(results jsonb) returns int language plpgsql security definer set search_path='' as $$
declare saved int;
begin
 saved:=public.cms_web_save(results);
 if saved<>jsonb_array_length(results) then raise exception 'Stale retry batch'; end if;
 update api_private.cms_retry_20270101 b set checked_at=now(),reason=left(r.reason,40),
   outcome=r.verdict,alternative_count=least(3,coalesce(r.alternative_count,0)),
   alternative=case when r.alternative=r.url and r.verdict in ('confirmed','unclear')
     and r.url like 'https://%' then left(r.url,1800) end
 from jsonb_to_recordset(results) r(t text,id uuid,verdict text,reason text,alternative text,url text,alternative_count int)
 where b.source_table=r.t and b.source_id=r.id and b.checked_at is null;
 return saved;
end$$;
revoke all on function public.cms_web_retry_claim(),public.cms_web_retry_save(jsonb) from public,anon,authenticated;
grant execute on function public.cms_web_retry_claim(),public.cms_web_retry_save(jsonb) to service_role;
notify pgrst,'reload schema';
