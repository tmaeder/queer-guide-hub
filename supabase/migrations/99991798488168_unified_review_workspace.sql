-- Reuse the authorized snapshot, search and proposal hydration. Rank records
-- before paging, keeping every independent task and decision fingerprint.
do $migration$
declare
  d text:=pg_get_functiondef('api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)'::regprocedure);
  patch record;
begin
  for patch in select * from (values
    ('FUNCTION api_private.get_admin_review_grouped_worklist(', 'FUNCTION api_private.review_workspace('),
    ('p_per_page integer DEFAULT 50)', 'p_per_page integer DEFAULT 50, p_group text DEFAULT ''record'', p_content text DEFAULT NULL, p_issue text DEFAULT NULL)'),
    ($a$IF v_prepared AND p_scope='human' AND p_sort='priority' AND p_queue_types IS NULL
  AND nullif(btrim(p_search),'') IS NULL THEN
  SELECT landing_totals INTO v_landing_totals FROM api_private.review_grouped_snapshot_state;
  IF v_landing_totals IS NOT NULL THEN
   RETURN v_summary||api_private.get_admin_review_grouped_landing(v_sources,v_landing_totals,v_page,v_size);
  END IF;
 END IF;$a$, ''),
    ($a$ paged AS MATERIALIZED (
  SELECT * FROM filtered
  ORDER BY safety_order DESC,confidence_order ASC NULLS LAST,created_at,id
  LIMIT v_size OFFSET (v_page-1)*v_size
 ), hydrated AS ($a$,
    $b$ identities as materialized (
  select a.*,coalesce(a.spec->>'table',c.item->>'entity_table',c.item->>'content_type','other') raw_kind,
    coalesce(a.spec->>'entity_id',c.item->>'entity_id') record_id,
    coalesce(c.item#>>'{meta,details,reason}',c.item#>>'{meta,issue_code}',c.item#>>'{meta,reason_code}',
      c.item#>>'{meta,review_type}',c.item#>>'{meta,field}',c.item->>'queue_type') issue,
    coalesce(c.item->>'source_label',c.item->>'queue_type') source_label
  from filtered a join public.admin_review_cases c on c.id=a.representative_id
 ), typed as materialized (
  select i.*,case raw_kind
    when 'venue' then 'venues' when 'event' then 'events' when 'city' then 'cities'
    when 'organization' then 'organizations' when 'personality' then 'personalities'
    when 'tag' then 'unified_tags' when 'village' then 'queer_villages'
    when 'country' then 'countries' when 'product' then 'marketplace_listings'
    when 'brand' then 'marketplace_brands' when 'milestone' then 'milestones'
    when 'hotel' then 'hotels' when 'news' then 'news_articles' else raw_kind end kind,
    case when pg_input_is_valid(i.record_id,'uuid') then i.record_id::uuid end rid
  from identities i
 ), labels as materialized (
  select t.*,kind||':'||coalesce(rid,t.id)::text as record_key,
    case p_group when 'source' then source_label when 'issue' then replace(issue,'_',' ')
      when 'city' then coalesce(city.name||coalesce(' · '||city.region_code,''),'City unavailable') end bucket
  from typed t
  left join public.cities city on p_group='city' and city.id=case t.kind
    when 'cities' then t.rid
    when 'venues' then (select city_id from public.venues where id=t.rid)
    when 'events' then (select city_id from public.events where id=t.rid)
    when 'organizations' then (select city_id from public.organizations where id=t.rid)
    when 'hotels' then (select city_id from public.hotels where id=t.rid)
    when 'personalities' then (select city_id from public.personalities where id=t.rid)
    when 'queer_villages' then (select city_id from public.queer_villages where id=t.rid)
    when 'milestones' then (select city_id from public.milestones where id=t.rid) end
  where (p_content is null or kind=p_content) and (p_issue is null or issue=p_issue)
 ), ordered as materialized (
  select l.*,row_number() over(order by safety_order desc,confidence_order asc nulls last,created_at,id) seq
  from labels l
 ), cards as materialized (
  select bucket,record_key,min(seq) first_row from ordered group by bucket,record_key
 ), ranked as (
  select *,row_number() over(order by bucket,first_row) ordinal from cards
 ), paged as materialized (
  select a.*,r.ordinal from ordered a join ranked r on a.record_key=r.record_key and a.bucket is not distinct from r.bucket
  where r.ordinal between (v_page-1)::bigint*v_size+1 and v_page::bigint*v_size
 ), hydrated AS ($b$),
    ('SELECT p.id,CASE WHEN p.spec','SELECT p.id,p.record_key,p.bucket,p.ordinal,p.seq,CASE WHEN p.spec'),
    ($a$'total',(SELECT count(*) FROM filtered),$a$,$b$'total',(select count(*) from cards),
    'workspace',true,'content_types',(select jsonb_agg(distinct kind order by kind) from typed),
    'issues',(select jsonb_agg(distinct issue order by issue) from typed where issue is not null and (p_content is null or kind=p_content)),$b$),
    ($a$jsonb_agg(item||jsonb_build_object($a$,$b$jsonb_agg(item||jsonb_build_object('record_key',record_key,'bucket',bucket,$b$),
    ('ORDER BY safety_order DESC,confidence_order ASC NULLS LAST,created_at,id)
   FROM hydrated','ORDER BY ordinal,seq)
   FROM hydrated')
  ) edits(anchor,replacement) loop
    if length(d)-length(replace(d,patch.anchor,''))<>length(patch.anchor) then
      raise exception 'Unexpected worklist definition at %',left(patch.anchor,48);
    end if;
    d:=replace(d,patch.anchor,patch.replacement);
  end loop;
  execute d;
end
$migration$;

create or replace function public.review_workspace(p_queue_types text[],p_search text,p_scope text,p_sort text,
  p_page integer,p_per_page integer,p_group text,p_content text,p_issue text)
returns jsonb language sql stable security invoker set search_path='' set statement_timeout='8s' as $$
 select api_private.review_workspace($1,$2,$3,$4,$5,$6,$7,$8,$9)
$$;

-- Count actual decisions only. Retry attempts and log activity are separate.
create or replace function api_private.review_resolutions(p_page integer)
returns jsonb language sql stable security definer set search_path='' as $$
 with allowed as materialized (
  select s->>'key' source,s->>'label' label from jsonb_array_elements(public.get_admin_review_summary()->'sources') s
 ), recent as materialized (
  select d.id,d.decided_at,d.decision,d.item_id,a.label from public.admin_review_decisions d
  join allowed a on a.source=d.queue_key
  where d.actor_kind='automation' and d.decision in ('approve','reject')
    and d.decided_at>now()-interval '24 hours'
 )
 select jsonb_build_object('total',(select count(*) from recent),'rows',coalesce((
   select jsonb_agg(x order by x.decided_at desc,x.id) from (
     select * from recent order by decided_at desc,id limit 30 offset greatest(p_page::bigint-1,0)*30
   ) x),'[]'::jsonb))
$$;
create or replace function public.review_resolutions(p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select api_private.review_resolutions(p_page)
$$;
revoke all on function api_private.review_workspace(text[],text,text,text,integer,integer,text,text,text),
 public.review_workspace(text[],text,text,text,integer,integer,text,text,text),
 api_private.review_resolutions(integer),public.review_resolutions(integer) from public,anon;
grant execute on function api_private.review_workspace(text[],text,text,text,integer,integer,text,text,text),
 public.review_workspace(text[],text,text,text,integer,integer,text,text,text),
 api_private.review_resolutions(integer),public.review_resolutions(integer) to authenticated;
