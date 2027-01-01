-- Recognize public address tokens only at a word boundary, never email domains.
create function api_private.cms_event_links(body text) returns setof text language sql immutable set search_path='' as $$
 select case when m[1] ~* '^https?://' then m[1] else 'https://'||m[1] end
 from regexp_matches(left(body,20000),$re$(?:^|[[:space:]<>(])((?:https?://[^[:space:]<>"'()]+|(?:www[.][a-z0-9.-]+[.][a-z]{2,24}|[a-z0-9-]+[.](?:com|org|net|de|fr|ch|co[.]uk|ca|us))(?:/[^[:space:]<>"'()]*)?))(?=$|[[:space:]<>"'(),;!?]|\.(?:[[:space:]]|$))$re$,'gi') m
$$;
revoke all on function api_private.cms_event_links(text) from public,anon,authenticated;

create or replace function public.cms_web_retry_claim() returns setof jsonb language sql security definer set search_path='' as $$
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
      select m u from public.events e cross join lateral api_private.cms_event_links(e.description) m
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


-- Revisit records processed before address expansion if they have additional candidates.
update api_private.cms_retry_20270101 b set checked_at=null,outcome=null,reason=null
 from public.events e where b.source_table='events' and e.id=b.source_id and b.checked_at is not null
 and b.outcome='unavailable' and b.alternative_count=0
 and exists(select from api_private.cms_event_links(e.description));

-- Recheck validated substitutes on future passes without editing published URLs.
do $$
declare current_def text;new_def text;
begin
 current_def:=pg_get_functiondef('public.cms_web_claim()'::regprocedure);
 new_def:=replace(current_def,'returning a.web_input||jsonb_build_object(',
 $replacement$returning a.web_input||coalesce((
   select jsonb_build_object('retry',true,'alternatives',jsonb_build_array(b.alternative))
   from api_private.cms_retry_20270101 b where b.source_table=a.source_table and b.source_id=a.source_id
    and b.alternative is not null and a.web_input?'discover'
 ),'{}'::jsonb)||jsonb_build_object($replacement$);
 if new_def=current_def then raise exception 'Unexpected claim definition';end if;
 execute new_def;
end$$;
