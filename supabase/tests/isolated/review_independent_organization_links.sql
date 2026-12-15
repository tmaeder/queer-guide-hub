\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create table public.admin_automations(slug text primary key,enabled boolean);
insert into public.admin_automations values('review_autonomy',true);
create table public.organizations(id uuid primary key,name text,roles text[],linkage_disposition text,primary_venue_id uuid,
 duplicate_of_id uuid,field_provenance jsonb,quality_dimensions jsonb,website text,updated_at timestamptz);
create table public.content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table public.org_link_suggestions(organization_id uuid,status text);
create table public.review_queue(entity_type text,entity_id uuid,status text,resolved_by uuid,details jsonb);
create table public.entity_quality_findings(id bigint primary key,entity_type text,entity_id uuid,dimension text,state text,
 reason_code text,evidence jsonb,waived_at timestamptz,checked_at timestamptz);
create table public.venues(id uuid,organization_id uuid,duplicate_of_id uuid);
create table public.hotels(id uuid,organization_id uuid,duplicate_of_id uuid);
create table public.marketplace_merchants(organization_id uuid);
create table public.marketplace_brands(organization_id uuid);
create table public.affiliate_partners(organization_id uuid);
create table public.news_sources(organization_id uuid);
create table public.admin_review_cases(id uuid primary key,family text,item jsonb,members jsonb,active boolean,updated_at timestamptz);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.business_brand_quality_events(entity_type text,entity_id uuid,dimension text,previous_value jsonb,new_value jsonb,reason_code text);
create function public.admin_review_item(text,uuid) returns jsonb language sql as $$
 select to_jsonb(f) from public.entity_quality_findings f where public.fixture_id('finding:'||f.id)=$2
  and f.dimension='linkage' and f.state in('pending','fail') and f.waived_at is null$$;
create function api_private.run_review_autonomy(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return jsonb_build_object('dry_run',p_dry_run,'logo_kept_current',0);end$$;
create function public.refresh_business_brand_quality() returns jsonb language plpgsql set search_path='public' as $$
begin
 -- Native producer has two guarded writes (organization and brand findings).
 perform 1 from(with rows as(select f.entity_type,f.entity_id,f.dimension,f.state,f.reason_code,f.evidence
  from public.entity_quality_findings f where false)
  select entity_type,entity_id,dimension,state,reason_code,evidence from rows) unused;
 with org as(select o.*,exists(select 1 from public.venues v where v.organization_id=o.id and v.duplicate_of_id is null) has_link from public.organizations o where o.duplicate_of_id is null),
 rows as(select 'organization'::text entity_type,o.id entity_id,v.dimension,v.state,v.reason_code,v.evidence from org o cross join lateral(values
      ('linkage',case when o.has_link or o.linkage_disposition in('standalone','not_applicable') then 'pass'
        when o.linkage_disposition='needs_review' then 'fail' else 'pending' end,
        case when o.has_link then 'linked_entity_present' when o.linkage_disposition='standalone' then 'verified_standalone'
          when o.linkage_disposition='not_applicable' then 'link_not_applicable' when o.linkage_disposition='needs_review' then 'expected_link_missing' else 'linkage_unresolved' end,
        jsonb_build_object('disposition',o.linkage_disposition)))v(dimension,state,reason_code,evidence))
 update public.entity_quality_findings f set state=next.state,reason_code=next.reason_code,evidence=next.evidence
 from(select entity_type,entity_id,dimension,state,reason_code,evidence from rows)next
 where f.entity_type=next.entity_type and f.entity_id=next.entity_id and f.dimension=next.dimension;
 return '{}';
end$$;
\ir ../../migrations/99991797263100_review_independent_organization_links.sql
\ir ../../migrations/99991797263101_review_organization_policy_bounds.sql

insert into public.organizations select fixture_id(n::text),'Organization '||n,array['community'],'pending',null,null,'{}',
 '{"contact":{"state":"fail"}}','https://organization.example/'||n,now() from generate_series(1,21)n;
insert into public.entity_quality_findings select n,'organization',fixture_id(n::text),'linkage','pending','linkage_unresolved','{}',null,now() from generate_series(1,21)n;
insert into public.entity_quality_findings select 1000+n,'organization',fixture_id(n::text),'contact','fail','contact_missing','{}',null,now() from generate_series(1,21)n;
insert into public.admin_review_cases select fixture_id('case'||n),'business_link',jsonb_build_object('entity_table','organizations','entity_id',fixture_id(n::text),
 'queue_type','business-quality','id',fixture_id('finding:'||n)),jsonb_build_array(jsonb_build_object('queue_type','business-quality','id',fixture_id('finding:'||n))),true,now() from generate_series(1,21)n;
update public.organizations set roles=array['support'] where id=fixture_id('2');
update public.organizations set roles=array['advocacy'] where id=fixture_id('3');
update public.organizations set roles=array['community','support'] where id=fixture_id('4');
update public.organizations set roles=array['seller'] where id=fixture_id('5');
update public.organizations set roles=array['community','seller'] where id=fixture_id('6');
update public.organizations set roles=array['venue'] where id=fixture_id('7');
update public.organizations set roles=array['brand'] where id=fixture_id('8');
update public.organizations set roles='{}' where id=fixture_id('9');
update public.organizations set linkage_disposition='needs_review' where id=fixture_id('10');
update public.organizations set primary_venue_id=fixture_id('venue') where id=fixture_id('11');
insert into public.org_link_suggestions values(fixture_id('12'),'pending');
update public.organizations set field_provenance='{"linkage_disposition":{"source":"human"}}' where id=fixture_id('13');
insert into public.content_revisions values('organizations',fixture_id('14'),'human',array['linkage_disposition']);
insert into public.venues values(fixture_id('venue15'),fixture_id('15'),null);
update public.entity_quality_findings set waived_at=now() where id=16;
update public.entity_quality_findings set evidence='{"manual_hold":true}' where id=17;
update public.organizations set duplicate_of_id=fixture_id('canonical') where id=fixture_id('18');
update public.organizations set roles=array['publisher'] where id=fixture_id('19');
update public.organizations set linkage_disposition='linked' where id=fixture_id('20');
update public.organizations set website=null where id=fixture_id('21');

-- Exercise the same human, proposal, role and relationship exclusions for organizers.
insert into public.organizations
select fixture_id('organizer:'||n),'Organizer '||n,
 case when n in(1,21) then array['organizer'] when cardinality(o.roles)=0 then o.roles
 else array_prepend('organizer',o.roles) end,
 o.linkage_disposition,o.primary_venue_id,o.duplicate_of_id,o.field_provenance,o.quality_dimensions,o.website,o.updated_at
from generate_series(1,21)n join public.organizations o on o.id=fixture_id(n::text);
insert into public.entity_quality_findings
select f.id+50,f.entity_type,fixture_id('organizer:'||n),f.dimension,f.state,f.reason_code,f.evidence,f.waived_at,f.checked_at
from generate_series(1,21)n join public.entity_quality_findings f on f.entity_id=fixture_id(n::text);
insert into public.admin_review_cases
select fixture_id('organizer-case'||n),'business_link',jsonb_build_object('entity_table','organizations',
 'entity_id',fixture_id('organizer:'||n),'queue_type','business-quality','id',fixture_id('finding:'||(50+n))),
 jsonb_build_array(jsonb_build_object('queue_type','business-quality','id',fixture_id('finding:'||(50+n)))),true,now()
from generate_series(1,21)n;
insert into public.org_link_suggestions values(fixture_id('organizer:12'),'pending');
insert into public.content_revisions values('organizations',fixture_id('organizer:14'),'human',array['linkage_disposition']);
insert into public.venues values(fixture_id('organizer-venue15'),fixture_id('organizer:15'),null);
-- Seller policy must retain completed proposals and holds recorded elsewhere.
insert into public.organizations select fixture_id(n::text),'Seller '||n,array['seller'],'pending',null,null,'{}',
 '{"contact":{"state":"fail"}}','https://seller.example/'||n,now() from generate_series(22,24)n;
insert into public.entity_quality_findings select n,'organization',fixture_id(n::text),'linkage','pending','linkage_unresolved','{}',null,now() from generate_series(22,24)n;
insert into public.entity_quality_findings select 1000+n,'organization',fixture_id(n::text),'contact','fail','contact_missing','{}',null,now() from generate_series(22,24)n;
insert into public.admin_review_cases select fixture_id('case'||n),'business_link',jsonb_build_object('entity_table','organizations','entity_id',fixture_id(n::text),
 'queue_type','business-quality','id',fixture_id('finding:'||n)),jsonb_build_array(jsonb_build_object('queue_type','business-quality','id',fixture_id('finding:'||n))),true,now() from generate_series(22,24)n;
insert into public.org_link_suggestions values(fixture_id('22'),'approved');
insert into public.review_queue values('organization',fixture_id('23'),'pending',null,'{"manual_hold":false}');
update public.entity_quality_findings set evidence='{"hard_blocker":true}' where id=24;
do $$begin
 assert not api_private.organization_link_is_optional(fixture_id('organizer:1'));
 assert api_private.reconcile_optional_organization_links(200,true)->>'optional_links'='5';
end$$;
\ir ../../migrations/99991797336082_review_independent_organizer_links.sql
\ir ../../migrations/99991797351290_review_independent_seller_links.sql

do $test$
declare r jsonb;before_orgs jsonb;after_orgs jsonb;
begin
 assert not api_private.organization_link_is_optional(fixture_id('missing'));
 assert api_private.organization_link_is_optional(fixture_id('organizer:1'));
 assert api_private.organization_link_is_optional(fixture_id('5'));
 assert api_private.organization_link_is_optional(fixture_id('organizer:5'));
 assert not api_private.organization_link_is_optional(fixture_id('22'));
 assert not api_private.organization_link_is_optional(fixture_id('23'));
 assert not api_private.organization_link_is_optional(fixture_id('24'));
 assert api_private.reconcile_optional_organization_links(200,true)->>'optional_links'='14';
 assert (select count(*) from public.entity_quality_findings where dimension='linkage' and state='not_applicable')=0;
 assert api_private.reconcile_optional_organization_links(0,false)->>'optional_links'='0';
 update public.admin_automations set enabled=false;
 assert api_private.reconcile_optional_organization_links(200,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 -- Exercise the recurring producer first: reconciliation must still retire its completed cases.
 perform public.refresh_business_brand_quality();
 perform public.refresh_business_brand_quality();
 assert (select evidence->>'manual_hold'='true' from public.entity_quality_findings where id=17), 'Producer erased manual hold';
 assert (select waived_at is not null from public.entity_quality_findings where id=16), 'Producer erased waiver';
 assert (select evidence->>'hard_blocker'='true' from public.entity_quality_findings where id=24), 'Producer erased hard blocker';
 assert (select count(*) from public.entity_quality_findings where dimension='linkage' and state='not_applicable')=14;
 select jsonb_agg(to_jsonb(o)-array['quality_dimensions','updated_at'] order by id) into before_orgs from public.organizations o;
 r:=api_private.run_review_autonomy(200,false);
 assert r#>>'{optional_organization_links,optional_links}'='14' and r#>>'{optional_organization_links,cases_closed}'='14';
 select jsonb_agg(to_jsonb(o)-array['quality_dimensions','updated_at'] order by id) into after_orgs from public.organizations o;
 assert before_orgs=after_orgs, 'Organization facts or linkage disposition changed';
 assert (select count(*) from public.admin_review_cases where not active)=14;
 assert (select count(*) from public.entity_quality_findings where dimension='contact' and state='fail')=45, 'Unrelated defects cleared';
 assert (select bool_and(quality_dimensions#>>'{contact,state}'='fail') from public.organizations), 'Other quality dimensions changed';
 assert (select count(*) from public.admin_review_repairs where reason='organization_link_optional:v1')=14;
 assert (select bool_and(next_value#>>'{finding,evidence,link_policy,version}'='independent_organization:v3')
  from public.admin_review_repairs where reason='organization_link_optional:v1'), 'Current policy not audited';
 assert api_private.reconcile_optional_organization_links(200,false)->>'optional_links'='0', 'Rule not idempotent';
 update public.organizations set roles=array['brand'] where id=fixture_id('1');
 update public.organizations set roles=array['organizer','brand'] where id=fixture_id('organizer:1');
 perform public.refresh_business_brand_quality();
 assert (select state='pending' and reason_code='linkage_unresolved' from public.entity_quality_findings where id=1), 'Required link did not reopen after role change';
 assert (select state='pending' and reason_code='linkage_unresolved' from public.entity_quality_findings where id=51), 'Organizer business-role requirement did not reopen';
 assert not has_function_privilege('anon','api_private.organization_link_is_optional(uuid)','execute');
 assert not has_function_privilege('authenticated','api_private.reconcile_optional_organization_links(integer,boolean)','execute');
 raise notice 'Independent organization/seller links: 14 eligible, 31 exclusions, immutable facts, completed proposals, manual holds/waivers, recurring producer and recovery, role-change reopening, policy audit, idempotence and ACLs passed';
end $test$;
rollback;
