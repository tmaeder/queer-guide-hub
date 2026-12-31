begin;
set local lock_timeout='4s';
-- Import URLs are evidence candidates, never replacements for a public website.
alter function api_private.web_input(text,jsonb) rename to web_input_direct;
create function api_private.web_input(t text,r jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare
 base jsonb:=api_private.web_input_direct(t,r);
 i uuid:=(r->>'id')::uuid;
 links text[]:='{}';
 city text:=r->>'city';
 k text:=t;
 extra jsonb:='{}';
 held constant jsonb:='{"skip":"protected"}';
begin
 if base->>'skip' is distinct from 'missing' then return base; end if;
 if nullif(r->>'duplicate_of_id','') is not null or r->>'review_status' in ('archived','rejected') then return held; end if;
 case t
 when 'events' then
  if r->>'is_public' is distinct from 'true' or r->>'review_status' is distinct from 'approved' then return held; end if;
  if r->>'event_type' in ('tour','retreat','cruise') then k:=r->>'event_type'; end if;
  links:=array(select s.source_url from public.event_sources s where s.event_id=i and s.source_url ~* '^https?://'
      order by s.is_primary desc nulls last,s.last_seen_at desc nulls last,s.id limit 3)
    ||array[r#>>'{enrichment_status,listing_url_removed,website}',r#>>'{enrichment_status,listing_url_removed,ticket_url}'];
  extra:=jsonb_build_object('day',left(r->>'start_date',10));
 when 'festivals' then
  if r->>'listed' is distinct from 'true' or r->>'merged_into_id' is not null then return held; end if;
  links:=array(select e.website from public.events e where e.festival_id=i and e.is_public
   and e.review_status='approved' and not coalesce(e.safety_gated,false) and e.website like 'https://%'
   order by e.start_date desc nulls last limit 3);
 when 'personalities' then
  if r->>'visibility' is distinct from 'public' or coalesce(r->>'review_status','') not in ('approved','manually_verified') then return held; end if;
  links:=array(select s.source_url from public.personality_sources s where s.personality_id=i and s.source_url like 'https://%'
    order by s.is_primary desc nulls last,s.last_seen_at desc nulls last,s.id limit 3);
  extra:=jsonb_build_object('qid',r->>'wikidata_qid');
 when 'organizations' then
  if r->>'status' is distinct from 'active' then return held; end if;
  links:=array[r#>>'{enrichment_status,listing_url_removed,website}'];
  -- Directory holds are independent. Do not disclose a held name to a search service.
  if not api_private.directory_visible('organization',i) then
   if links[1] is null then return base; end if;
   extra:='{"noSearch":true}';
  end if;
 when 'unified_tags' then
  if r->>'status' is distinct from 'active' or r->>'restoration_review_required'='true' then return held; end if;
  extra:=jsonb_build_object('qid',r->>'wikidata_id');
 when 'news_articles' then
  if r->>'published_at' is null or r->>'archived_at' is not null then return held; end if;
  if r->>'media_type'='podcast' then
   select jsonb_build_object('feed',s.url,'guid',left(r->>'url',300),'publisher',left(r->>'publisher_name',100))
    into extra from public.news_sources s where s.id=(r->>'source_id')::uuid;
  end if;
 when 'guides' then
  if r->>'status' is distinct from 'published' then return held; end if;
 when 'cms_landmarks' then
  if r->>'needs_review' is distinct from 'false' then return held; end if;
 else return base;
 end case;
 if t in ('cms_landmarks','organizations','guides','festivals','events') and nullif(city,'') is null then
  select name into city from public.cities where id=(r->>'city_id')::uuid;
 end if;
 links:=array(select u from unnest(links) with ordinality z(u,n)
   where u ~* '^https?://[^ /]+[.][^ /]+' and length(u)<=1800 and u !~* '^https?://([^/]+[.])?queer[.]guide([:/]|$)'
   group by u order by min(n) limit 3);
 return jsonb_strip_nulls(jsonb_build_object('name',left(coalesce(r->>'name',r->>'title'),220),'kind',k,
   'city',left(city,90),'utility',coalesce(r->>'publication_role'='utility',false),
   'links',links,'discover',true)||coalesce(extra,'{}'::jsonb));
end $$;
revoke all on function api_private.web_input(text,jsonb) from public,anon,authenticated;

-- Each normal run reserves discovery slots, even during the existing website backlog.
create index cms_web_discovery_due on api_private.cms_relevance(web_due)
 where web_due is not null and web_input ? 'discover';
create index cms_web_discovery_kind on api_private.cms_relevance((web_input->>'kind'),web_due)
 where web_due is not null and web_input ? 'discover';
create or replace function public.cms_web_claim() returns setof jsonb language sql security definer set search_path='' as $$
 with discovered as (
  select j.source_table,j.source_id from unnest(array['events','tour','cruise','retreat','festivals',
   'cms_landmarks','guides','organizations','personalities','marketplace_listings','news_articles','unified_tags','milestones']) k
  cross join lateral (select a.source_table,a.source_id from api_private.cms_relevance a
    where a.web_input ? 'discover' and a.web_input->>'kind'=k and a.web_due<=now() and a.web_revision=a.updated_at and a.score is not null
    order by web_due limit 1 for update skip locked) j
 ), additional as (
  select a.source_table,a.source_id from api_private.cms_relevance a
  where a.web_input ? 'discover' and a.web_due<=now() and a.web_revision=a.updated_at and a.score is not null
    and not exists(select from discovered d where d.source_table=a.source_table and d.source_id=a.source_id)
  order by web_due limit (14-(select count(*) from discovered)) for update skip locked
 ), reserved as (select * from discovered union all select * from additional), regular as (
  select j.source_table,j.source_id from unnest(array['events','tour','cruise','retreat','festivals',
   'cms_landmarks','guides','organizations','personalities','marketplace_listings','news_articles','unified_tags','milestones']) k
  cross join lateral (select a.source_table,a.source_id from api_private.cms_relevance a
    where a.web_input->>'kind'=k and a.web_due<=now() and a.web_revision=a.updated_at and a.score is not null
    and not exists(select from reserved d where d.source_table=a.source_table and d.source_id=a.source_id)
    order by web_due limit 1 for update skip locked) j
 ), heads as (select * from reserved union all select * from regular), rest as (
  select a.source_table,a.source_id from api_private.cms_relevance a
    where a.web_due<=now() and a.web_revision=a.updated_at and a.score is not null
    and not exists(select from heads h where h.source_table=a.source_table and h.source_id=a.source_id)
    order by web_due limit (32-(select count(*) from heads)) for update skip locked
 ), batch as (select * from heads union all select * from rest)
 update api_private.cms_relevance a set web_due=now()+interval '4 minutes',web_lease=gen_random_uuid()
 from batch b where a.source_table=b.source_table and a.source_id=b.source_id
 returning a.web_input||jsonb_build_object('lease',a.web_lease,'id',a.source_id,'table',a.source_table)
$$;
create or replace function public.cms_web_save(results jsonb) returns integer language plpgsql security definer set search_path='' as $$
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
 and r.verdict in ('confirmed','unavailable','unsafe','mismatch','unclear','missing')
 and (r.verdict<>'missing' or a.web_input ? 'discover')
 and (r.verdict<>'confirmed' or (length(trim(r.excerpt))>=12 and r.url ~ '^https://[^/@ ]+/'));
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.cms_web_claim(),public.cms_web_save(jsonb) from public,anon,authenticated;
grant execute on function public.cms_web_claim(),public.cms_web_save(jsonb) to service_role;


notify pgrst,'reload schema';
commit;
