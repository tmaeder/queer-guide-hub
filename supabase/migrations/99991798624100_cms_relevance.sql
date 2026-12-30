-- Advisory only. Never write a workflow decision or enqueue AI calls.
begin;
set local lock_timeout='3s';
create table api_private.cms_relevance (
 source_table text not null, source_id uuid not null, record_label text,
 score smallint check(score between 0 and 100), reason text,
 updated_at timestamptz not null default now(), primary key(source_table,source_id)
);
alter table api_private.cms_relevance enable row level security;
revoke all on api_private.cms_relevance from public,anon,authenticated;
grant select on api_private.cms_relevance to authenticated;
create policy staff_relevance on api_private.cms_relevance for select to authenticated using
 ((select api_private.has_any_role_jwt(array['admin','editor','moderator']::public.app_role[])));
create index cms_relevance_pending on api_private.cms_relevance(updated_at) where score is null;
create index cms_relevance_queue on api_private.cms_relevance(score,updated_at);

create function api_private.score_relevance(t text,r jsonb)
returns table(points smallint, explanation text) language plpgsql stable set search_path='' as $$
declare
 body text:=left(concat_ws(' ',r->>'description',r->>'excerpt',r->>'dek',r->>'significance'),12000);
 direct boolean:=body ~* '\m(queer[[:alpha:]]*|lgbt[[:alpha:]]*|lgbtiqa|lsbti[[:alpha:]]*|lesbian[s]?|lesbisch[[:alpha:]]*|schwul[[:alpha:]]*|gay[s]?|transgender|nonbinary|bisexual[[:alpha:]]*|intersex[[:alpha:]]*|same-sex|homophob[[:alpha:]]*|transphob[[:alpha:]]*)\M';
 link boolean:=coalesce(r->>'canonical_url',r->>'url',r->>'website',r->>'external_url',r->>'ticket_url','') ~* '^https?://[^ /]+\.[^ /]+';
 strong boolean:=coalesce((r->>'lgbti_relevance_score')::numeric>=0.8,false);
 verdict text;
begin
 points:=55;
 if r->>'safety_gated'='true' then
   explanation:='Protected record. Review manually.';
 elsif t='organizations' then
   select d.verdict into verdict from api_private.directory_decisions d
    where d.kind='organization' and d.entity_id=(r->>'id')::uuid;
   if verdict='supported' then points:=95; explanation:='Directory evidence confirmed.';
   elsif verdict='unsupported' then points:=0; explanation:='Directory evidence rejected. Verify a current direct source.';
   else explanation:='Verify a matching external source in Directory review.'; end if;
 elsif r->>'review_status' in ('rejected','rejected_relevance') or r->>'quality_status'='rejected'
   or (t='marketplace_listings' and coalesce(r->>'overview_exclusion_reasons','[]') not in ('[]','{}',''))
 then points:=0; explanation:='Existing exclusion. Resolve the source check first.';
 elsif t='personalities' then
   if r->>'lgbti_connection' in ('activist','ally','representation','community_member')
     and r->>'lgbti_connection_source' ~* '^https?://[^ /]+\.[^ /]+'
     and length(trim(r->>'lgbti_details'))>=30 and r->>'review_status' in ('approved','manually_verified')
   then points:=85; explanation:='Reviewed connection with details and a source link. Verify public work or self-disclosure.';
   else explanation:='Check public work or a first-person source. Never infer identity.'; end if;
 elsif t='unified_tags' then
   if r->>'status' in ('deprecated','merged') or r->>'source_review_status'='required_missing'
   then points:=10; explanation:='Check replacement or required source.';
   elsif r->>'status'='active' and r->>'restoration_review_required' is distinct from 'true'
    and (r->>'human_reviewed'='true' or r->>'publication_role_reviewed_at' is not null)
    and r->>'source_review_status' in ('complete','general_reference','not_required')
    and (r->>'source_required' is distinct from 'true' or r->>'source_review_status'='complete')
    and r->>'publication_role' in ('utility','article','entity_redirect')
   then points:=85; explanation:='Reviewed taxonomy use. Tags alone cannot confirm relevance.';
   else explanation:='Check taxonomy role, review and source requirements.'; end if;
 elsif not direct then
   if strong or length(trim(body))>0 then explanation:='Check for a specific community connection in the content.';
   else points:=15; explanation:='No descriptive evidence. Add programme, context or audience.'; end if;
 elsif length(trim(body))<45 then explanation:='Add context beyond a brief mention.';
 elsif t='events' and strong and link and r->>'review_status'='approved' then
   points:=90; explanation:='Reviewed event, strong relevance signal, programme text and link.';
 elsif t='marketplace_listings' and strong and link and r->>'review_status'='approved' then
   points:=85; explanation:='Reviewed offer with relevance signal, description and link.';
 elsif t='news_articles' and strong and link and r->>'quality_status'='passed'
    and coalesce(r->>'auto_publish_blocked_reasons','[]') in ('[]','{}','') then
   points:=90; explanation:='Article summary and relevance signal agree with news checks.';
 elsif t='milestones' and r->>'quality_status'='ready' and r->>'review_status'='approved'
   and jsonb_path_exists(r,'$.sources[*].url ? (@ like_regex "^https?://[^ /]+[.][^ /]+")') then
   points:=90; explanation:='Reviewed historical context and citation.';
 elsif t='guides' and r->>'last_verified_at' is not null and
   (r->>'review_due_at' is null or (r->>'review_due_at')::timestamptz>now()) then
   points:=85; explanation:='Verified guide with community context. Review is current.';
 elsif t='cms_landmarks' and link and r->>'needs_review'='false' and nullif(r->>'data_source','') is not null then
   points:=85; explanation:='Documented place context, source and no outstanding place review.';
 elsif t='festivals' and link and r->>'listed'='true' and (r->>'festival_type') ~* '^(pride|queer|lgbt[qia+]*)$' then
   points:=85; explanation:='Listed community festival with programme context and link.';
 else points:=65; explanation:=case t
   when 'guides' then 'Verify the guide and review deadline.'
   when 'milestones' then 'Check historical citations and milestone review.'
   when 'cms_landmarks' then 'Check place history, source and place review.'
   when 'festivals' then 'Confirm festival programme, category and source.'
   else 'Verify the specific audience, source link and existing relevance or quality review.' end;
 end if;
 return next;
end $$;
revoke all on function api_private.score_relevance(text,jsonb) from public,anon,authenticated;

create function api_private.refresh_relevance(batch_size int default 4000) returns int
language plpgsql security definer set search_path='' as $$
declare b record; n int:=0;
begin
 for b in
   select source_table as t,array_agg(source_id) ids from (
    select source_table,source_id from api_private.cms_relevance where score is null
    order by updated_at desc limit batch_size for update skip locked
   ) jobs group by source_table
 loop
   if b.t not in ('events','festivals','organizations','guides','cms_landmarks','milestones',
      'personalities','unified_tags','marketplace_listings','news_articles') then continue; end if;
   execute format($q$
     update api_private.cms_relevance a set score=s.points,reason=s.explanation,
       record_label=case when v.r->>'safety_gated'='true' then 'Protected record'
         else left(coalesce(v.r->>'title',v.r->>'name'),180) end,updated_at=now()
     from (select x.id,to_jsonb(x) r from public.%I x where x.id=any($1) offset 0) v
     cross join lateral api_private.score_relevance($2,v.r) s
     where a.source_table=$2 and a.source_id=v.id
   $q$,b.t) using b.ids,b.t;
   delete from api_private.cms_relevance where source_table=b.t and source_id=any(b.ids) and score is null;
   n:=n+cardinality(b.ids);
 end loop;
 return n;
end $$;
revoke all on function api_private.refresh_relevance(int) from public,anon,authenticated;

-- Quality can cap a positive signal immediately. No synthetic Quality approvals.
create view public.cms_relevance with (security_invoker=true) as
 select a.source_table,a.source_id,a.record_label,a.updated_at,
 case when a.score>=80 and q.state in ('review','failed','blocked','changes_requested') then 65 else a.score end as score,
 case when a.score>=80 and q.state in ('review','failed','blocked','changes_requested')
 then 'Resolve outstanding Quality checks. '||a.reason else a.reason end as reason
 from api_private.cms_relevance a left join public.cms_quality q using(source_table,source_id);
create view public.cms_relevance_inbox with (security_invoker=true) as
 select r.*,q.version,q.state,q.output,q.checked_at,q.decided_at,q.cases,q.has_cases
 from public.cms_relevance r left join public.cms_quality_inbox q using(source_table,source_id);
revoke all on public.cms_relevance,public.cms_relevance_inbox from public,anon;
grant select on public.cms_relevance,public.cms_relevance_inbox to authenticated;

-- Read recently changed rows without installing hooks on busy import tables.
-- A nightly reconciliation covers missing timestamps, outages and deletions.
create function api_private.seed_relevance(full_scan boolean default false) returns void language plpgsql security definer set search_path='' as $$
declare t text; since_ts timestamptz:=case when full_scan then '-infinity' else now()-interval '15 minutes' end;
begin
 foreach t in array array['events','festivals','organizations','guides','cms_landmarks',
 'milestones','personalities','unified_tags','marketplace_listings','news_articles'] loop
  execute format($q$
    insert into api_private.cms_relevance as a(source_table,source_id,updated_at)
    select %L,x.id,now() from public.%I x
    where (x.updated_at >= $1 or $2 or $3='cms_landmarks')
    and not exists(select from api_private.cms_relevance z where z.source_table=$3 and z.source_id=x.id
      and (z.score is null or x.updated_at is null or z.updated_at>=x.updated_at))
    on conflict(source_table,source_id) do update set score=null,reason=null,record_label=null,updated_at=now()
    where a.score is not null and exists (
      select from public.%I y where y.id=a.source_id and y.updated_at>a.updated_at
    )
  $q$,t,t,t) using since_ts,full_scan,t;
  if full_scan then
   execute format('delete from api_private.cms_relevance a where source_table=%L and not exists(select from public.%I y where y.id=a.source_id)',t,t);
  end if;
 end loop;
 update api_private.cms_relevance a set score=null,updated_at=now(),reason=null
 where source_table='organizations' and score is not null and exists(
   select from api_private.directory_decisions d where d.kind='organization' and d.entity_id=a.source_id and d.checked_at>a.updated_at);
 if full_scan then
   update api_private.cms_relevance set score=null,updated_at=now(),reason=null where source_table in ('guides','cms_landmarks','organizations');
 end if;
end $$;
revoke all on function api_private.seed_relevance(boolean) from public,anon,authenticated;
select cron.schedule('cms-relevance-seed','13 3 * * *','select api_private.seed_relevance(true)');
select cron.schedule('cms-relevance-changes','* * * * *','select api_private.seed_relevance(false)');
select cron.schedule('cms-relevance-refresh','* * * * *','select api_private.refresh_relevance()');
notify pgrst,'reload schema';
commit;
