\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;create schema cron;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create table public.admin_automations(slug text primary key,enabled boolean);
insert into public.admin_automations values('business_brand_quality_refresh',true),('review_automatic_resolution',true);
create table cron.job(jobname text primary key,schedule text,command text);
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$begin
 insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command;return 1;end$$;
create table public.organizations(id uuid primary key,name text,status text default 'active',duplicate_of_id uuid,primary_venue_id uuid,
 city_id uuid,country_id uuid,roles text[] default array['venue'],claimed_by uuid,claim_status text default 'unclaimed',last_verified_at timestamptz,
 field_provenance jsonb default '{}',address text,postal_code text,timezone text,latitude numeric check(latitude between -90 and 90),longitude numeric check(longitude between -180 and 180),description text,
 safety_gated boolean default false,quality_checked_at timestamptz,quality_dimensions jsonb,updated_at timestamptz default now());
create table public.venues(id uuid primary key,organization_id uuid,name text,duplicate_of_id uuid,closed_at timestamptz,city_id uuid,country_id uuid,
 review_status text default 'approved',safety_gated boolean default false,address text,postal_code text,timezone text,latitude numeric,longitude numeric,updated_at timestamptz default now());
create table public.venue_merge_audit(id uuid primary key,keep_id uuid,drop_id uuid,created_at timestamptz default now(),undone_at timestamptz);
create table public.hotels(id uuid,organization_id uuid,duplicate_of_id uuid);
create table public.marketplace_brands(organization_id uuid);create table public.marketplace_merchants(organization_id uuid);
create table public.affiliate_partners(organization_id uuid);create table public.news_sources(organization_id uuid);
create table public.content_revisions(source_table text,source_id uuid,actor_kind text);
create table public.entity_quality_findings(entity_type text,entity_id uuid,dimension text,state text default 'pending',waived_at timestamptz,evidence jsonb default '{}');
create table public.review_queue(entity_type text,entity_id uuid,status text default 'pending',resolved_by uuid,details jsonb default '{}');
create table public.business_brand_quality_events(entity_type text check(entity_type in('organization','marketplace_brand')),entity_id uuid,dimension text,previous_value jsonb,new_value jsonb,reason_code text);
create table public.cities(id uuid,country_id uuid,latitude numeric,longitude numeric);
create table public.countries(id uuid,code text);
-- Geometry helpers are fixture stubs; exact city/country guards are exercised below.
create function public.entity_location_country_matches(uuid,numeric,numeric) returns boolean language sql as $$select true$$;
create function public.geo_countries_equivalent(text,text) returns boolean language sql as $$select $1=$2$$;
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql as $$select 0::numeric$$;
\ir :native_business_location_functions
create trigger aa_location_primary before insert or update of primary_venue_id on public.organizations
 for each row execute function public.inherit_primary_entity_location();
create trigger zz_location_org_sync after insert or update of organization_id,address,city_id,country_id,postal_code,latitude,longitude,timezone on public.venues
 for each row execute function public.sync_entity_location_to_organization();
\ir ../../migrations/99991797329499_review_canonical_business_links.sql
create table fixture_links(n integer primary key,o uuid,d uuid,k uuid,a uuid);
insert into fixture_links select n,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid() from generate_series(1,51)n;
insert into public.countries values('00000000-0000-0000-0000-000000000002','DE');
insert into public.cities values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',50,8);
insert into public.organizations(id,name,primary_venue_id,city_id,country_id,field_provenance,address,postal_code,timezone,latitude,longitude,description)
 select o,'Generated profile '||n,d,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
 jsonb_build_object('identity',jsonb_build_object('source','unified_location','venue_id',d,'ambiguous_candidates','[]'::jsonb)),
 'Existing street','12345','Europe/Berlin',50,8,'Keep existing description '||n from fixture_links;
insert into public.venues(id,organization_id,name,duplicate_of_id,city_id,country_id,address,postal_code,timezone,latitude,longitude)
 select d,o,'Retired venue '||n,k,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Existing street','12345','Europe/Berlin',50,8 from fixture_links;
insert into public.venues(id,name,city_id,country_id,address,postal_code,timezone,latitude,longitude)
 select k,'Canonical venue '||n,'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Existing street','12345','Europe/Berlin',50,8 from fixture_links;
insert into public.venue_merge_audit select a,k,d,now(),null from fixture_links;
insert into public.entity_quality_findings(entity_type,entity_id,dimension) select 'organization',o,'linkage' from fixture_links;
update public.organizations set claimed_by=gen_random_uuid() where id=(select o from fixture_links where n=3);
update public.organizations set last_verified_at=now() where id=(select o from fixture_links where n=4);
update public.organizations set field_provenance=jsonb_set(field_provenance,'{identity,source}','"human"') where id=(select o from fixture_links where n=5);
update public.organizations set field_provenance=field_provenance||'{"primary_venue_id":{"human_reviewed":false}}' where id=(select o from fixture_links where n=6);
update public.organizations set field_provenance=field_provenance||'{"description":{"human_reviewed":true}}' where id=(select o from fixture_links where n=7);
update public.organizations set field_provenance='{}' where id=(select o from fixture_links where n=8);
update public.organizations set roles=array['venue','publisher'] where id=(select o from fixture_links where n=9);
update public.organizations set city_id=gen_random_uuid() where id=(select o from fixture_links where n=10);
update public.organizations set country_id=gen_random_uuid() where id=(select o from fixture_links where n=11);
delete from public.venue_merge_audit where id=(select a from fixture_links where n=12);
update public.venue_merge_audit set undone_at=now() where id=(select a from fixture_links where n=13);
update public.venues set closed_at=now() where id=(select k from fixture_links where n=14);
update public.venues set review_status='pending' where id=(select k from fixture_links where n=15);
update public.venues set duplicate_of_id=gen_random_uuid() where id=(select k from fixture_links where n=16);
update public.venues set organization_id=gen_random_uuid() where id=(select k from fixture_links where n=17);
insert into public.organizations(id,name,primary_venue_id) select gen_random_uuid(),'Competing owner',k from fixture_links where n=18;
insert into public.venues(id,organization_id,name) select gen_random_uuid(),o,'Independent live venue' from fixture_links where n=19;
insert into public.hotels select gen_random_uuid(),o,null from fixture_links where n=20;
insert into public.marketplace_brands select o from fixture_links where n=21;
insert into public.marketplace_merchants select o from fixture_links where n=22;
insert into public.affiliate_partners select o from fixture_links where n=23;
insert into public.news_sources select o from fixture_links where n=24;
update public.organizations set address='Existing headquarters' where id=(select o from fixture_links where n=2);
update public.organizations set address=null where id=(select o from fixture_links where n=25);
update public.organizations set postal_code=null where id=(select o from fixture_links where n=26);
update public.organizations set timezone=null where id=(select o from fixture_links where n=27);
update public.organizations set latitude=null,longitude=null where id=(select o from fixture_links where n=28);
insert into public.content_revisions select 'organizations',o,'human' from fixture_links where n=29;
insert into public.content_revisions select 'venues',d,'human' from fixture_links where n=30;
insert into public.content_revisions select 'venues',k,'human' from fixture_links where n=31;
update public.entity_quality_findings set evidence='{"manual_hold":true}' where entity_id=(select o from fixture_links where n=32);
update public.entity_quality_findings set waived_at=now() where entity_id=(select o from fixture_links where n=33);
insert into public.review_queue(entity_type,entity_id,details) select 'organization',o,'{"manual_review_required":true}' from fixture_links where n=34;
insert into public.review_queue(entity_type,entity_id,details) select 'venue',k,'{"hard_blocker":true}' from fixture_links where n=35;
insert into public.review_queue(entity_type,entity_id,details) select 'venues',d,'{"force_review":true}' from fixture_links where n=36;
update public.organizations set safety_gated=true where id=(select o from fixture_links where n=37);
update public.organizations set field_provenance=jsonb_set(field_provenance,'{identity,ambiguous_candidates}','["ambiguous"]') where id=(select o from fixture_links where n=38);
update public.organizations set status='archived' where id=(select o from fixture_links where n=39);
update public.organizations set duplicate_of_id=gen_random_uuid() where id=(select o from fixture_links where n=40);
update public.venues set country_id=gen_random_uuid() where id=(select d from fixture_links where n=41);
update public.venues set city_id=gen_random_uuid() where id=(select d from fixture_links where n=42);
update public.organizations set claim_status='pending' where id=(select o from fixture_links where n=43);
update public.organizations set field_provenance=field_provenance||'{"website":{"reviewed_by":"owner"}}' where id=(select o from fixture_links where n=44);
update public.organizations set field_provenance=jsonb_set(field_provenance,'{identity,venue_id}',to_jsonb(gen_random_uuid())) where id=(select o from fixture_links where n=45);
update public.organizations set latitude=null,longitude=null where id=(select o from fixture_links where n=51);
update public.venues set latitude=999 where id=(select k from fixture_links where n=51);
update public.organizations set status='draft' where id in(select o from fixture_links where n>=46);
create table fixture_org_before as select id,to_jsonb(o.*) snapshot from public.organizations o;
create table fixture_venue_before as select id,to_jsonb(v.*) snapshot from public.venues v;
create table fixture_finding_before as select entity_id,to_jsonb(f.*) snapshot from public.entity_quality_findings f;
do $old_contract$
declare r jsonb;
begin
 r:=api_private.reconcile_canonical_business_links(1,false);
 assert(r->>'failed')::int=1 and(r->>'changed')::int=0,'Legacy audit constraint failure not reproduced';
 assert(select count(*)=1 from public.business_brand_quality_events where new_value->>'error_code'='23514');
 assert not exists(select from public.organizations o join fixture_org_before b using(id) where to_jsonb(o.*)<>b.snapshot),'Legacy failure leaked organization changes';
 assert not exists(select from public.venues v join fixture_venue_before b using(id) where to_jsonb(v.*)<>b.snapshot),'Legacy failure leaked venue changes';
end $old_contract$;
\ir ../../migrations/99991797331290_review_business_link_audit_contract.sql
do $test$
declare r jsonb;refused boolean;command text;
begin
 assert not has_function_privilege('anon','api_private.reconcile_canonical_business_links(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.reconcile_canonical_business_links(integer,boolean)','execute');
 assert has_function_privilege('service_role','api_private.reconcile_canonical_business_links(integer,boolean)','execute');
 r:=api_private.reconcile_canonical_business_links(100);assert (r->>'candidates')::int=6 and (r->>'changed')::int=0,'Candidate protection failed';
 assert not exists(select from public.organizations o join fixture_org_before b using(id) where to_jsonb(o.*)<>b.snapshot),'Dry run changed organizations';
 assert not exists(select from public.venues v join fixture_venue_before b using(id) where to_jsonb(v.*)<>b.snapshot),'Dry run changed venues';
 assert(select count(*)=1 from public.business_brand_quality_events),'Dry run wrote audit';
 r:=api_private.reconcile_canonical_business_links(0,false);assert(r->>'candidates')::int=0;
 perform set_config('fixture.actor',gen_random_uuid()::text,true);
 refused:=false;begin perform api_private.reconcile_canonical_business_links(1,false);
 exception when raise_exception then assert sqlerrm='Automatic business links require an internal actor';refused:=true;end;assert refused;
 perform set_config('fixture.actor','',true);
 update public.admin_automations set enabled=false where slug='business_brand_quality_refresh';
 r:=api_private.reconcile_canonical_business_links(100,false);assert r->>'skipped'='paused';
 update public.admin_automations set enabled=true where slug='business_brand_quality_refresh';
 update public.admin_automations set enabled=false where slug='review_automatic_resolution';
 r:=api_private.reconcile_canonical_business_links(100,false);assert r->>'skipped'='paused';
 update public.admin_automations set enabled=true where slug='review_automatic_resolution';
 r:=api_private.reconcile_canonical_business_links(1,false);assert(r->>'candidates')::int=1 and(r->>'changed')::int=1 and(r->>'failed')::int=0,'Bounded native apply failed';
 r:=api_private.reconcile_canonical_business_links(100,false);assert(r->>'changed')::int=5 and(r->>'failed')::int=0,'Remaining eligible link failed';
 assert(select count(*)=6 from public.business_brand_quality_events where reason_code='canonical_business_link:v1'),'Organization audit missing';
 assert(select bool_and(previous_value#>'{canonical_venue,organization_id}'='null'::jsonb and new_value#>>'{canonical_venue,organization_id}'=entity_id::text) from public.business_brand_quality_events where reason_code='canonical_business_link:v1'),'Canonical ownership audit missing';
 assert(select bool_and(o.primary_venue_id=f.k and v.organization_id=f.o) from fixture_links f join public.organizations o on o.id=f.o join public.venues v on v.id=f.k where f.n in(1,2,25,26,27,28));
 assert not exists(select from public.organizations o join fixture_org_before b using(id) where to_jsonb(o.*)-array['primary_venue_id','field_provenance','updated_at','address','postal_code','timezone','latitude','longitude']<>b.snapshot-array['primary_venue_id','field_provenance','updated_at','address','postal_code','timezone','latitude','longitude']),'Native triggers changed unrelated content';
 assert(select address='Existing headquarters' from public.organizations where id=(select o from fixture_links where n=2)),'Existing address was overwritten';
 assert(select address='Existing street' from public.organizations where id=(select o from fixture_links where n=25)),'Missing address did not inherit';
 assert(select postal_code='12345' from public.organizations where id=(select o from fixture_links where n=26)),'Missing postal code did not inherit';
 assert(select timezone='Europe/Berlin' from public.organizations where id=(select o from fixture_links where n=27)),'Missing timezone did not inherit';
 assert(select latitude=50 and longitude=8 from public.organizations where id=(select o from fixture_links where n=28)),'Missing coordinate pair did not inherit';
 assert(select field_provenance#>>'{location_inheritance,contract}'='canonical_business_link:v1' from public.organizations where id=(select o from fixture_links where n=25)),'Gap fill provenance missing';
 assert not exists(select from public.organizations o join fixture_links f on f.o=o.id join fixture_org_before b on b.id=o.id where f.n>=3 and f.n not in(25,26,27,28) and to_jsonb(o.*)<>b.snapshot),'Protected organization changed';
 assert not exists(select from public.venues v join fixture_links f on f.d=v.id join fixture_venue_before b on b.id=v.id where to_jsonb(v.*)<>b.snapshot),'Retired venue changed';
 assert not exists(select from public.entity_quality_findings f join fixture_finding_before b using(entity_id) where to_jsonb(f.*)<>b.snapshot),'Repair waived or resolved a finding';
 r:=api_private.reconcile_canonical_business_links(100,false);assert(r->>'candidates')::int=0,'Repair is not idempotent';
 select j.command into strict command from cron.job j where jobname='business_canonical_link_repair';
 assert command like '%statement_timeout=''110s''%' and command like '%reconcile_canonical_business_links(10,false)%';
 assert(select schedule='6-59/15 * * * *' from cron.job where jobname='business_canonical_link_repair');
 execute command;
 assert(select count(*)=6 from public.business_brand_quality_events where reason_code='canonical_business_link:v1'),'Recurring pass duplicated audit';
end $test$;
-- Inject native trigger and audit failures, then verify both writes roll back.
create function fixture_break_primary() returns trigger language plpgsql set search_path='public' as $$begin
 if current_setting('fixture.break_native',true)='yes' then
  if exists(select from fixture_links where n=46 and o=new.id) then new.description:='Unexpected native mutation';end if;
  if exists(select from fixture_links where n=47 and o=new.id) then return null;end if;
 end if;return new;end$$;
create trigger fixture_break_primary before update of primary_venue_id on public.organizations for each row execute function fixture_break_primary();
create function fixture_break_venue() returns trigger language plpgsql set search_path='public' as $$begin
 if current_setting('fixture.break_native',true)='yes' then
  if exists(select from fixture_links where n=48 and k=new.id) then new.name:='Unexpected venue mutation';end if;
  update public.venues set name='Unexpected retired mutation' where id in(select d from fixture_links where n=49 and k=new.id);
 end if;return new;end$$;
create trigger fixture_break_venue before update of organization_id on public.venues for each row execute function fixture_break_venue();
create function fixture_break_audit() returns trigger language plpgsql set search_path='public' as $$begin
 if current_setting('fixture.break_native',true)='yes' and new.reason_code='canonical_business_link:v1'
  and exists(select from fixture_links where n=50 and o=new.entity_id) then raise exception 'Audit unavailable';end if;return new;end$$;
create trigger fixture_break_audit before insert on public.business_brand_quality_events for each row execute function fixture_break_audit();
do $rollback$
declare i integer;r jsonb;before_org jsonb;before_venue jsonb;before_duplicate jsonb;
begin
 perform set_config('fixture.break_native','yes',true);
 for i in 46..51 loop
  update public.organizations set status='active' where id=(select o from fixture_links where n=i);
  select to_jsonb(o.*) into before_org from public.organizations o where id=(select f.o from fixture_links f where n=i);
  select to_jsonb(v.*) into before_venue from public.venues v where id=(select k from fixture_links where n=i);
  select to_jsonb(v.*) into before_duplicate from public.venues v where id=(select d from fixture_links where n=i);
  r:=api_private.reconcile_canonical_business_links(100,false);assert(r->>'candidates')::int=1 and(r->>'failed')::int=1 and(r->>'changed')::int=0,'Native failure escaped';
  assert(select to_jsonb(o.*)=before_org from public.organizations o where id=(select f.o from fixture_links f where n=i)),'Failed repair changed organization';
  assert(select to_jsonb(v.*)=before_venue from public.venues v where id=(select k from fixture_links where n=i)),'Failed repair attached canonical owner';
  assert(select to_jsonb(v.*)=before_duplicate from public.venues v where id=(select d from fixture_links where n=i)),'Failed repair changed retired venue';
  r:=api_private.reconcile_canonical_business_links(100,false);assert(r->>'candidates')::int=0,'Unchanged failure retried endlessly';
  update public.organizations set quality_checked_at=now(),quality_dimensions='{"linkage":"pending"}',updated_at=now() where id=(select o from fixture_links where n=i);
  r:=api_private.reconcile_canonical_business_links(100,false);assert(r->>'candidates')::int=0,'Routine quality refresh retried failed content';
  update public.organizations set status='draft' where id=(select o from fixture_links where n=i);
 end loop;
 assert(select count(*)=7 from public.business_brand_quality_events where reason_code='canonical_business_link_failed:v1'),'Failure audit missing or duplicated';
 perform set_config('fixture.break_native','no',true);
 update public.organizations set status='active',description='Updated upstream source' where id=(select o from fixture_links where n=46);
 r:=api_private.reconcile_canonical_business_links(100,false);assert(r->>'changed')::int=1 and(r->>'failed')::int=0,'Changed source could not retry';
 raise notice 'Canonical business links: audited merge identity, 39 refusal cases, native location triggers, audited gap fills, existing-content preservation, pause, bounded recurring work, production audit constraint, preserved failure audit and retried policy version, organization audit with both link snapshots, idempotence, six atomic failure/rollback paths including invalid source coordinates and stable-input retry suppression passed';
end $rollback$;
rollback;
