begin;
set local lock_timeout='3s';
-- Source candidates are service-only. The CMS sees only the checked URL and excerpt.
alter table api_private.cms_relevance
 add column web_revision timestamptz, add column web_input jsonb,
 add column web_verdict text, add column web_url text, add column web_quote text,
 add column web_checked_at timestamptz, add column web_due timestamptz,
 add column web_lease uuid, add column web_attempts int not null default 0;
revoke select on api_private.cms_relevance from authenticated;
grant select(source_table,source_id,record_label,score,reason,updated_at,web_revision,web_verdict,
 web_url,web_quote,web_checked_at) on api_private.cms_relevance to authenticated;
create index cms_web_dirty on api_private.cms_relevance(updated_at desc)
 where web_revision is distinct from updated_at and score is not null;
create index cms_web_due on api_private.cms_relevance(web_due) where web_due is not null;
create index cms_relevance_entity on api_private.cms_relevance(source_id);

create function api_private.web_input(t text,r jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare i uuid:=(r->>'id')::uuid; links text[]; city text; content_kind text:=t;
begin
 if r->>'safety_gated'='true' then return jsonb_build_object('skip','protected'); end if;
 case t
 when 'events','festivals' then
   links:=array[r->>'website',r->>'ticket_url']; city:=r->>'city';
   if t='events' and r->>'event_type' in ('tour','cruise','retreat') then content_kind:=r->>'event_type'; end if;
 when 'cms_landmarks' then links:=array[r->>'website',r->>'data_source'];
 when 'organizations' then
   links:=array[r->>'website',(select evidence->>'external_source' from api_private.directory_decisions
     where kind='organization' and entity_id=i)];
 when 'personalities' then links:=array[r->>'lgbti_connection_source',r->>'website_url',r->>'wikipedia_url'];
 when 'news_articles' then links:=array[r->>'canonical_url',r->>'url'];
 when 'marketplace_listings' then links:=array[r->>'external_url',r->>'website'];
 when 'milestones' then
   links:=array(select coalesce(s->>'url',s#>>'{}') from jsonb_array_elements(
    case when jsonb_typeof(r->'sources')='array' then r->'sources' else '[]' end) s limit 12);
 when 'guides' then
   links:=array(select unnest(p.source_urls) from public.guide_picks p where p.guide_id=i and not p.is_orphaned order by p.position limit 10)
    ||array(select m[1] from public.guide_sections g cross join lateral regexp_matches(g.body_md,'(https://[^[:space:])>]+)','g') m where g.guide_id=i order by g.position limit 10)
    ||array(select m[1] from regexp_matches(r->>'intro_md','(https://[^[:space:])>]+)','g') m);
 when 'unified_tags' then
   links:=array(select source_url from public.tag_sources where tag_id=i and rejected_at is null and is_public order by verified_at desc nulls last limit 5)
    ||array[r->>'wikipedia_url'];
 else raise exception 'Unknown content type';
 end case;
 if t in ('cms_landmarks','organizations','guides') then
   select name into city from public.cities where id=(r->>'city_id')::uuid;
 end if;
 links:=array(select u from unnest(links) with ordinality l(u,n)
   where u ~* '^https?://[^ /]+[.][^ /]+' and length(u)<=1800
    and u !~* '^https?://([^/]+[.])?queer[.]guide([:/]|$)' group by u order by min(n) limit 3);
 if cardinality(links)=0 then return jsonb_build_object('skip','missing'); end if;
 return jsonb_build_object('name',left(coalesce(r->>'name',r->>'title'),220),'kind',content_kind,'links',links,
    'city',left(city,90),'utility',coalesce(r->>'publication_role'='utility',false));
end $$;
revoke all on function api_private.web_input(text,jsonb) from public,anon,authenticated;

create function api_private.stage_web_relevance(batch_size int default 3000) returns int
language plpgsql security definer set search_path='' as $$
declare b record; n int:=0;
begin
 for b in select source_table as t,array_agg(source_id) ids from (
   select source_table,source_id from api_private.cms_relevance
    where web_revision is distinct from updated_at and score is not null
    order by updated_at desc limit batch_size for update skip locked
 ) jobs group by source_table loop
  if b.t not in ('events','festivals','cms_landmarks','guides','organizations','personalities',
    'marketplace_listings','news_articles','unified_tags','milestones') then continue; end if;
  execute format($q$
   with inputs as materialized (
    select x.id,api_private.web_input($2,to_jsonb(x)) as val from public.%I x where x.id=any($1)
   )
   update api_private.cms_relevance a set web_revision=a.updated_at,web_input=v.val,
    web_verdict=case when web_input=v.val then web_verdict else coalesce(v.val->>'skip','queued') end,
    web_due=case when v.val?'skip' then null when web_input=v.val and web_lease is null then web_due
      else now() end,
    web_checked_at=case when web_input=v.val then web_checked_at end,
    web_url=case when web_input=v.val then web_url end,
    web_quote=case when web_input=v.val then web_quote end,
    web_attempts=case when web_input=v.val then web_attempts else 0 end,web_lease=null
   from inputs v where a.source_table=$2 and a.source_id=v.id
  $q$,b.t) using b.ids,b.t;
  n:=n+cardinality(b.ids);
 end loop;
 return n;
end $$;
revoke all on function api_private.stage_web_relevance(int) from public,anon,authenticated;

-- Reserve a slot for each collection before filling unused capacity from the backlog.
create index cms_web_kind_due on api_private.cms_relevance((web_input->>'kind'),web_due) where web_due is not null;
create function public.cms_web_claim() returns setof jsonb language sql security definer set search_path='' as $$
 with heads as (
  select j.source_table,j.source_id from unnest(array['events','tour','cruise','retreat','festivals',
   'cms_landmarks','guides','organizations','personalities','marketplace_listings','news_articles','unified_tags','milestones']) k
  cross join lateral (select a.source_table,a.source_id from api_private.cms_relevance a
    where a.web_input->>'kind'=k and a.web_due<=now() and a.web_revision=a.updated_at and a.score is not null
    order by web_due limit 1 for update skip locked) j
 ), rest as (
  select a.source_table,a.source_id from api_private.cms_relevance a
    where a.web_due<=now() and a.web_revision=a.updated_at and a.score is not null
    and not exists(select from heads h where h.source_table=a.source_table and h.source_id=a.source_id)
    order by web_due limit (32-(select count(*) from heads)) for update skip locked
 ), batch as (select * from heads union all select * from rest)
 update api_private.cms_relevance a set web_due=now()+interval '4 minutes',web_lease=gen_random_uuid()
 from batch b where a.source_table=b.source_table and a.source_id=b.source_id
 returning a.web_input||jsonb_build_object('lease',a.web_lease,'id',a.source_id,'table',a.source_table)
$$;
create function public.cms_web_save(results jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare n int;
begin
 update api_private.cms_relevance a set web_verdict=r.verdict,web_lease=null,
   web_url=case when r.url ~ '^https://[^/@ ]+/' then left(r.url,1800) end,
   web_quote=case when r.verdict='confirmed' then left(r.excerpt,260) end,
   web_checked_at=now(),web_attempts=case when r.verdict='unavailable' then least(8,web_attempts+1) else 0 end,
   web_due=now()+case when r.verdict='unavailable' then interval '2 hours'*power(2,least(web_attempts,6))
     when r.verdict='unsafe' then interval '30 days'
     when a.source_table in ('events','festivals','news_articles','marketplace_listings') then interval '14 days'
     else interval '30 days' end
 from jsonb_to_recordset(results) r(id uuid,t text,lease uuid,verdict text,url text,excerpt text)
 where a.source_table=r.t and a.source_id=r.id and a.web_revision=a.updated_at and a.score is not null
 and a.web_lease=r.lease and a.web_due>now()
 and r.verdict in ('confirmed','unavailable','unsafe','mismatch','unclear')
 and (r.verdict<>'confirmed' or (length(trim(r.excerpt))>=12 and r.url ~ '^https://[^/@ ]+/'));
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.cms_web_claim(),public.cms_web_save(jsonb) from public,anon,authenticated;
grant execute on function public.cms_web_claim(),public.cms_web_save(jsonb) to service_role;

create or replace view public.cms_relevance with (security_invoker=true) as
 select a.source_table,a.source_id,a.record_label,a.updated_at,
 case when a.score is null then null
   when a.score=0 then 0
   when w.status='confirmed' and q.state in ('review','failed','blocked','changes_requested') then least(a.score,65)
   when w.status='confirmed' and a.source_table in ('organizations','personalities','unified_tags','milestones','guides','cms_landmarks')
     and a.score<80 then least(75,a.score+10)
   when w.status='confirmed' then greatest(a.score,90)
   when w.status='mismatch' then least(30,a.score)
   when w.status='unclear' then least(55,a.score)
   else least(65,a.score) end as score,
 concat_ws(' ',case w.status
   when 'confirmed' then 'Matching external evidence.'
   when 'missing' then 'Add a direct public source.'
   when 'protected' then 'No external request for protected content.'
   when 'unsafe' then 'Replace the unsuitable source URL.'
   when 'mismatch' then 'Page does not clearly identify this record. Check the source.'
   when 'unclear' then 'Page lacks clear supporting evidence. Check the passage.'
   when 'unavailable' then 'Page unavailable. Automatic retry scheduled.'
   when 'expired' then 'Evidence expired. Recheck scheduled.'
   else 'Website check pending.' end,
   case when q.state in ('review','failed','blocked','changes_requested') then 'Resolve outstanding Quality checks.' end,
   case when w.status<>'confirmed' or a.score=0 or a.source_table in ('organizations','personalities','unified_tags','milestones','guides','cms_landmarks') then a.reason end) as reason,
 w.status as web_status,
 case when a.web_revision=a.updated_at and a.score is not null then a.web_url end as web_url,
 case when w.status='confirmed' then a.web_quote end as web_quote,
 case when a.web_revision=a.updated_at and a.score is not null then a.web_checked_at end as web_checked_at
 from api_private.cms_relevance a left join public.cms_quality q using(source_table,source_id)
 cross join lateral (select case when a.web_revision is distinct from a.updated_at or a.score is null then 'queued'
  when a.web_verdict='confirmed' and a.web_checked_at<now()-case when a.source_table in
    ('events','festivals','news_articles','marketplace_listings') then interval '14 days' else interval '30 days' end then 'expired'
  else coalesce(a.web_verdict,'queued') end status offset 0) w;
create or replace view public.cms_relevance_inbox with (security_invoker=true) as
 select r.source_table,r.source_id,r.record_label,r.updated_at,r.score,r.reason,
 q.version,q.state,q.output,q.checked_at,q.decided_at,q.cases,q.has_cases,
 r.web_status,r.web_url,r.web_quote,r.web_checked_at
 from public.cms_relevance r left join public.cms_quality_inbox q using(source_table,source_id);
select cron.schedule('cms-web-stage','* * * * *','select api_private.stage_web_relevance()');
select cron.schedule('cms-web-linked-sources','20 3 * * *',
 $cmd$update api_private.cms_relevance set web_revision=null where source_table in ('unified_tags','guides')$cmd$);
insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
values ('cms_web_relevance','CMS website evidence','Check current external pages for the advisory CMS relevance score.',
 'system',true,'{"type":"schedule"}','[]',
 jsonb_build_object('type','cron','jobname','cms_web_relevance',
 'command',$cmd$select public.job_enqueue_automation('cms_web_relevance')$cmd$,
 'job','{"kind":"invoke_function","function":"cms-web-relevance","timeout_ms":100000,"max_attempts":1,"body":{}}'::jsonb),
 '* * * * *','active');
select cron.schedule(slug,schedule,action->>'command') from public.admin_automations where slug='cms_web_relevance';
notify pgrst,'reload schema';
commit;
