create table api_private.cms_search_20270101 (
 source_table text not null,source_id uuid not null,primary key(source_table,source_id),
 searched_at timestamptz, candidates text[], checked_at timestamptz, result text,
 matched_url text, lease uuid, previous_due timestamptz, input_hash text
);
alter table api_private.cms_search_20270101 enable row level security;
revoke all on api_private.cms_search_20270101 from public,anon,authenticated;
create index cms_search_due on api_private.cms_search_20270101(searched_at) where checked_at is null and cardinality(candidates)>0;
insert into api_private.cms_search_20270101(source_table,source_id)
select source_table,source_id from api_private.cms_retry_20270101 where outcome='unavailable';
create function public.cms_web_search_claim() returns setof jsonb language sql security definer set search_path='' as $$
with picks as materialized (
 select b.source_table,b.source_id,a.web_due,gen_random_uuid() token
 from api_private.cms_search_20270101 b join api_private.cms_relevance a using(source_table,source_id)
 where b.checked_at is null and cardinality(b.candidates)>0 and b.input_hash=md5(a.web_input::text)
 and a.web_revision=a.updated_at and a.score is not null and a.web_due is not null
 and not a.web_input ?| array['skip','noSearch'] and a.web_verdict in ('unavailable','queued','missing')
 and (a.web_lease is null or a.web_due<=now())
 and exists(select from public.admin_automations where slug='cms_web_relevance' and enabled and lifecycle_state='active')
 and exists(select from cron.job where jobname='cms_web_relevance' and active)
 order by b.searched_at limit 16 for update of a,b skip locked
), reserved as (
 update api_private.cms_search_20270101 b set lease=p.token,previous_due=p.web_due
 from picks p where p.source_table=b.source_table and p.source_id=b.source_id returning b.*
)
update api_private.cms_relevance a set web_lease=b.lease,web_due=now()+interval '4 minutes'
from reserved b where a.source_table=b.source_table and a.source_id=b.source_id
returning (a.web_input-'feed'-'guid')||jsonb_build_object('table',a.source_table,'id',a.source_id,
 'lease',b.lease,'links',b.candidates,'strictDate',true,'discover',true,'noSearch',true)
$$;
create function public.cms_web_search_save(results jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare accepted jsonb; n int;
begin
 with matched as (
  update api_private.cms_search_20270101 b set checked_at=now(),result=r.v->>'verdict',
   matched_url=case when r.v->>'verdict' in ('confirmed','unclear') then r.v->>'url' end
  from jsonb_array_elements(results) r(v),api_private.cms_relevance a
  where b.source_id=(r.v->>'id')::uuid and b.source_table=r.v->>'t' and b.lease=(r.v->>'lease')::uuid
   and b.checked_at is null and a.source_id=b.source_id and a.source_table=b.source_table
   and a.web_lease=b.lease and a.web_due>now() and a.web_revision=a.updated_at and a.score is not null
   and md5(a.web_input::text)=b.input_hash and r.v->>'verdict' in ('confirmed','unclear','unavailable','unsafe','mismatch')
  returning r.v
 )
 select jsonb_agg(v) filter(where v->>'verdict' in ('confirmed','unclear')),count(*) into accepted,n from matched;
 if accepted is not null then
   if public.cms_web_save(accepted)<>jsonb_array_length(accepted) then raise exception 'Stale source';end if;
   update api_private.cms_retry_20270101 b set alternative=r.url
   from jsonb_to_recordset(accepted) r(t text,id uuid,url text) where b.source_table=r.t and b.source_id=r.id;
 end if;
 -- Unmatched third-party pages do not disprove or replace the original evidence.
 update api_private.cms_relevance a set web_lease=null,web_due=b.previous_due
 from api_private.cms_search_20270101 b,jsonb_to_recordset(results) r(t text,id uuid,lease uuid)
 where b.source_table=r.t and b.source_id=r.id and b.lease=r.lease and b.checked_at is not null
 and a.source_table=b.source_table and a.source_id=b.source_id and a.web_lease=b.lease;
 return n;
end $$;
revoke all on function public.cms_web_search_claim(),public.cms_web_search_save(jsonb) from public,anon,authenticated;
grant execute on function public.cms_web_search_claim(),public.cms_web_search_save(jsonb) to service_role;
notify pgrst,'reload schema';
