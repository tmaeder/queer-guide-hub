#!/usr/bin/env python3
"""Test source/ownership refusals in disposable PostgreSQL, without npm installs."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
ROOT=Path(__file__).resolve().parents[3]
PG=Path(os.environ.get('PG_BINDIR','/opt/homebrew/opt/postgresql@17/bin'))
schema="""
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;
create function auth.uid()returns uuid language sql as 'select null::uuid';
create function assert_admin_or_internal()returns void language sql as 'select';
create table events(id uuid primary key,title text,start_date timestamptz,end_date timestamptz,event_type text default 'other',
 duplicate_of_id uuid,data_source text default 'qcal',external_id text,field_provenance jsonb default '{}',
 updated_at timestamptz default now(),description text default 'Keep description',is_public boolean default false,
 latitude numeric default 47,longitude numeric default 8,venue_id uuid);
create table event_sources(id uuid primary key,event_id uuid,source_slug text,source_entity_id text,source_url text,payload_hash text,payload jsonb);
create table event_quality_issues(id uuid primary key,event_id uuid,issue_code text,status text default 'open',
 detector text default 'event-quality-scan',reviewed_by uuid,reviewed_at timestamptz,resolution text,resolved_at timestamptz,evidence jsonb default '{}');
create table event_quality_current(event_id uuid,open_issue_codes text[],issue_codes text[],quality_score int default 61);
create table content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table admin_automations(slug text,enabled boolean);insert into admin_automations values('review_automatic_resolution',true);
create function event_quality_findings(uuid)returns table(issue_code text)language sql stable set search_path=public as
 'select ''CATEGORY_UNRESOLVED''from events where id=$1 and event_type=''other'' union all select ''IMAGE_MISSING''';
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean)returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return '{"publisher_description_findings":0}'::jsonb || jsonb_build_object('dry_run',p_dry_run,'existing',0);end$$;
insert into events(id,title,start_date,external_id)
 select md5(n::text)::uuid,'Board Game Night','2026-10-25T12:00:00Z',n::text from generate_series(1,31)n;
update events set title='Drag Brunch'where id=md5('2')::uuid;
update events set title='Sunday Meditation Class'where id=md5('3')::uuid;
update events set title='Queer Climb Night'where id=md5('4')::uuid;
update events set title='Youth Art Showcase'where id=md5('5')::uuid;
insert into event_sources select e.id,e.id,'qcal',e.external_id,'https://qcal.app/event/'||e.external_id,repeat('a',64),
 jsonb_build_object('normalized',jsonb_build_object('sourceId',e.external_id,'title',e.title,'start_date',e.start_date,
 'metadata',jsonb_build_object('source','qcal')),'raw',jsonb_build_object('title',e.title,'slug',e.external_id,'url','https://qcal.app/event/'||e.external_id))from events e;
insert into event_quality_issues(id,event_id,issue_code)select id,id,'CATEGORY_UNRESOLVED'from events;
insert into event_quality_current select id,array['CATEGORY_UNRESOLVED','IMAGE_MISSING'],array['CATEGORY_UNRESOLVED','IMAGE_MISSING'],61 from events;
update events set field_provenance='{"event_type":{"source":"human"}}'where id=md5('6')::uuid;
insert into content_revisions values('events',md5('7')::uuid,'human',array['event_type']);
update event_quality_issues set evidence='{"manual_hold":"TRUE"}'where id=md5('8')::uuid;
update event_quality_issues set evidence='{"manual_review_required":true}'where id=md5('9')::uuid;
update event_quality_issues set reviewed_by=md5('human')::uuid where id=md5('10')::uuid;
update event_quality_issues set reviewed_at=now()where id=md5('11')::uuid;
update event_quality_issues set resolution='retain'where id=md5('12')::uuid;
update event_quality_issues set status='accepted'where id=md5('13')::uuid;
update events set duplicate_of_id=md5('1')::uuid where id=md5('14')::uuid;
update events set event_type='social'where id=md5('15')::uuid;
update event_sources set source_entity_id='wrong'where id=md5('16')::uuid;
update event_sources set payload_hash='invalid'where id=md5('17')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,title}','"Wrong"')where id=md5('18')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,title}','"Wrong"')where id=md5('19')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,start_date}','"bad timestamp"')where id=md5('20')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,start_date}','"2026-10-26T12:00:00Z"')where id=md5('21')::uuid;
update event_sources set source_url='https://evil.example/22'where id=md5('22')::uuid;
update events set title='Book Club: Drag Show'where id=md5('23')::uuid;
update events set title='Pride and Prejudice'where id=md5('24')::uuid;
update event_quality_issues set detector='human'where id=md5('25')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,source}','"unknown"')where id=md5('26')::uuid;
update events set data_source='ticketmaster',title='Drag Show'where id in(select md5(n::text)::uuid from generate_series(27,30)n);
update event_sources s set source_slug='ticketmaster',source_url=null,payload=jsonb_build_object('normalized',
 jsonb_build_object('name','Drag Show','sourceId',s.source_entity_id,'sourceName','ticketmaster',
 'dates',jsonb_build_object('start','2026-10-25T12:00:00Z'),
 'metadata',jsonb_build_object('ticketmaster_id',s.source_entity_id)))where id in(select md5(n::text)::uuid from generate_series(27,30)n);
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,ticketmaster_id}','"wrong"')where id=md5('28')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,dates,start}','"2026-10-26T12:00:00Z"')where id=md5('29')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,sourceName}','"unknown"')where id=md5('30')::uuid;
insert into event_sources select md5('duplicate-source')::uuid,event_id,source_slug,source_entity_id,source_url,payload_hash,payload from event_sources where id=md5('31')::uuid;
create table before_events as select id,to_jsonb(e) value from events e;
"""
checks="""
do $$declare r jsonb;label text;begin
 foreach label in array array['Pride and Prejudice','Book Club: Drag Show','The Drag Show: Painting Class',
 'Bear Night','Leather Weekend','Karaoke','Comedy of Errors','Drag Racing','Games Night']loop
  if api_private.source_explicit_event_format(label)is not null then raise exception 'Ambiguous title accepted: %',label;end if;
 end loop;
 if api_private.source_explicit_event_format(null)is not null then raise exception 'Null title';end if;
 r:=api_private.reconcile_source_event_formats(100,true);
 if(r->>'corrected_events')::int<>6 or exists(select 1 from admin_review_repairs)then raise exception 'Dry result %',r;end if;
 if exists(select 1 from events e join before_events b using(id)where to_jsonb(e)<>b.value)then raise exception 'Dry wrote';end if;
 r:=api_private.reconcile_source_event_formats(2,true);if(r->>'corrected_events')::int<>2 then raise exception 'Batch bound';end if;
 r:=api_private.reconcile_source_event_formats(0,false);if(r->>'corrected_events')::int<>0 then raise exception 'Zero bound';end if;
 update admin_automations set enabled=false;
 r:=api_private.reconcile_source_event_formats(100,false);if r->>'skipped'<>'paused'then raise exception 'Pause ignored';end if;
 update admin_automations set enabled=true;
 if has_function_privilege('authenticated','api_private.reconcile_source_event_formats(integer,boolean)','execute')then raise exception 'Browser access';end if;
 r:=api_private.run_review_automatic_resolution(100,false);
 if(r#>>'{source_event_formats,corrected_events}')::int<>6 or not(r?'publisher_description_findings')then raise exception 'Hook failed %',r;end if;
 if(select count(*)from admin_review_repairs)<>12 then raise exception 'Audits missing';end if;
 if exists(select 1 from events e join before_events b using(id)where e.id not in(select md5(n::text)::uuid from generate_series(1,5)n union all select md5('27')::uuid)and to_jsonb(e)<>b.value)then raise exception 'Refused record changed';end if;
 if exists(select 1 from events e join before_events b using(id)where (to_jsonb(e)-'event_type'-'field_provenance'-'updated_at')<>(b.value-'event_type'-'field_provenance'-'updated_at'))then raise exception 'Protected event changed';end if;
 if exists(select 1 from event_quality_current where quality_score<>61 or not('IMAGE_MISSING'=any(open_issue_codes)))then raise exception 'Unrelated issue changed';end if;
 r:=api_private.reconcile_source_event_formats(100,false);if(r->>'corrected_events')::int<>0 or(select count(*)from admin_review_repairs)<>12 then raise exception 'Not idempotent';end if;
end$$;
"""
paths=list((ROOT/'supabase/migrations').glob('*_source_explicit_event_formats.sql'));assert len(paths)==1
title_formats = (ROOT/'supabase/migrations/99991793933440_review_publisher_title_formats.sql').read_text()
title_checks = """
do $test$
begin
 if exists(
  select 1 from (values
   ('CLUB KID Advance Screening','film'),
   ('Basketball Open Gym','sports'),
   ('Bead Making Class','workshop'),
   ('Academy Weekly Game Night','social'),
   ('Between Sessions: Art Show by Therapists','art'),
   ('Drag Cabaret','drag'),
   ('Drag Show and Drag Cabaret','drag'),
   ('Basketball Open Gym and Film Screening',null),
   ('Board Game Night and Advance Screening',null),
   ('Art Showroom',null),
   ('Game Nightlife',null),
   ('A Queer Evening',null)
  ) examples(title, expected)
  where api_private.source_explicit_event_format(title) is distinct from expected
 ) then raise exception 'Explicit format or ambiguity boundary changed';end if;
end $test$;
"""
additional_formats = (ROOT/'supabase/migrations/99991793933460_review_additional_explicit_event_formats.sql').read_text()
additional_checks = r"""
do $test$
begin
 if exists(
  select 1 from (values
   ('Annual Halloween Bash!', 'party'),
   ('Death Becomes Them Costume Ball', 'party'),
   ('Weekly Run', 'sports'),
   ('Sapphic Friendsgiving Potluck', 'social'),
   ('Self-Defense Class', 'workshop'),
   ('How to Live in a House on Fire: Staged Reading & Talkback', 'theater'),
   ('Frights & Delights: A Halloween Double Feature', 'film'),
   ('Costume Ball and Drag Show', null),
   ('Weekly Run and Happy Hour', null),
   ('Happy Hour in the Patch and Rocky Horror Picture Show', null),
   ('Halloween Edition', null),
   ('Bears & Scares', null)
  ) examples(title, expected)
  where api_private.source_explicit_event_format(title) is distinct from expected
 ) then raise exception 'Additional source formats or ambiguity boundary changed';end if;
end $test$;
"""
recurring_formats = (ROOT/'supabase/migrations/99991793933520_review_recurring_source_format_labels.sql').read_text()
recurring_checks = r"""
do $test$
begin
 if exists(
  select 1 from (values
   ('Ukraine is Queer vol. 5 (Mezipatra shorts screening)', 'film'),
   ('Fall Flag Football Games (Week 7)', 'sports'),
   ('DC Front Runners Saturday Walk and Run', 'sports'),
   ('First Fridays Member Mixer', 'social'),
   ('LAGLCC November Networking Mixer', 'social'),
   ('House Music Night', 'party'),
   ('Friday Night Rotating DJs', 'party'),
   ('Jamie''s Birthday Bash', 'party'),
   ('Member Mixer and Shorts Screening', null),
   ('Flag Football Games and Birthday Bash', null),
   ('Flag Football Fundraiser', null),
   ('Community Walk and Run', null),
   ('DJ Workshop', null)
  ) examples(title, expected)
  where api_private.source_explicit_event_format(title) is distinct from expected
 ) then raise exception 'Recurring source formats or ambiguity boundary changed';end if;
end $test$;
"""
publisher_formats = next((ROOT/'supabase/migrations').glob('*_review_explicit_publisher_formats.sql')).read_text()
publisher_checks = """
insert into events(id,title,start_date,external_id,data_source)
 select md5(n::text)::uuid,case when n=33 then 'LGBT Families Meet-Up' else 'Pride Fundraiser Dinner' end,
  '2026-10-25T12:00:00Z',n::text,'lgbtnetwork' from generate_series(32,37)n;
insert into event_sources
 select e.id,e.id,e.data_source,e.external_id,'https://lgbtnetwork.org/events/occurrence-'||e.external_id||'/',repeat('a',64),
 jsonb_build_object('normalized',jsonb_build_object('sourceId',e.external_id,'title',e.title,'start_date',e.start_date,
  'metadata',jsonb_build_object('source','lgbtnetwork','wp_id',e.external_id,
   'url','https://lgbtnetwork.org/events/occurrence-'||e.external_id||'/')),
  'raw',jsonb_build_object('id',e.external_id,'title',e.title,'start',e.start_date,'slug','occurrence-'||e.external_id,
   'url','https://lgbtnetwork.org/events/occurrence-'||e.external_id||'/'))
 from events e where e.data_source='lgbtnetwork';
insert into event_quality_issues(id,event_id,issue_code)
 select id,id,'CATEGORY_UNRESOLVED' from events where data_source='lgbtnetwork';
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,wp_id}','"wrong"') where id=md5('34')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,start}','"2026-10-26T12:00:00Z"') where id=md5('35')::uuid;
update event_sources set source_url='https://untrusted.example/occurrence-36/' where id=md5('36')::uuid;
update event_quality_issues set evidence='{"manual_hold":true}' where id=md5('37')::uuid;
do $test$ declare result jsonb;begin
 if exists(
  select 1 from (values
   ('Pancake Breakfast','social'),
   ('Open Play Tennis','sports'),
   ('Run from Downtown Park','sports'),
   ('Bikepacking 101 with Devin','workshop'),
   ('Halloween Queeraoke','social'),
   ('Townie Masquerade Ball','party'),
   ('Family Meet-Up','meetup'),
   ('Fall Into Pride Fundraiser Dinner','fundraiser'),
   ('Pancake Breakfast and Open Play Tennis',null),
   ('Masquerade Ball and Drag Show',null),
   ('Bikepacking 101 and Family Meet-Up',null),
   ('Halloween at the Park',null)
  ) examples(title,expected) where api_private.source_explicit_event_format(title) is distinct from expected
 ) then raise exception 'Publisher format or ambiguity boundary changed'; end if;
 result:=api_private.reconcile_source_event_formats(100,false);
 if (result->>'corrected_events')::int<>2
  or (select event_type from events where id=md5('32')::uuid)<>'fundraiser'
  or (select event_type from events where id=md5('33')::uuid)<>'meetup'
  or exists(select 1 from events where id in(select md5(n::text)::uuid from generate_series(34,37)n) and event_type<>'other')
 then raise exception 'Publisher identity guards failed %',result; end if;
end $test$;
"""
outxout_formats = (ROOT/'supabase/migrations/99991795984917_review_outxout_source_formats.sql').read_text()
outxout_checks = """
insert into events(id,title,start_date,end_date,external_id,data_source)
 select md5(n::text)::uuid,'Weekly Drag Show','2026-12-20T06:00:00Z','2026-12-20T07:45:00Z','event/occurrence-'||n,'outxout'
 from generate_series(1001,1025)n;
update events set title='Board Game Night' where id=md5('1002')::uuid;
insert into event_sources
 select e.id,e.id,'outxout',e.external_id,'https://outxout.com/'||e.external_id,repeat('b',64),
 jsonb_build_object('raw',jsonb_build_object('event_id',e.id,'event_slug',split_part(e.external_id,'/',2),
  'event_display_name',e.title,'start_date',e.start_date,'end_date',e.end_date,'event_type','weekly'),
 'normalized',jsonb_build_object('sourceId',e.external_id,'title',e.title,'start_date',e.start_date,'event_type','other',
  'metadata',jsonb_build_object('source','outxout','source_native_id',e.id,'url','https://outxout.com/'||e.external_id)))
 from events e where e.data_source='outxout';
insert into event_quality_issues(id,event_id,issue_code) select id,id,'CATEGORY_UNRESOLVED' from events where data_source='outxout';
insert into event_quality_current select id,array['CATEGORY_UNRESOLVED','IMAGE_MISSING'],array['CATEGORY_UNRESOLVED','IMAGE_MISSING'],61 from events where data_source='outxout';
update event_sources set payload=jsonb_set(payload,'{raw,event_slug}','"wrong"') where id=md5('1003')::uuid;
update event_sources set source_url='https://untrusted.example/event/occurrence-1004' where id=md5('1004')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,source_native_id}',to_jsonb(md5('other')::uuid)) where id=md5('1005')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,event_id}','"invalid"') where id=md5('1006')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,event_display_name}','"Wrong"') where id=md5('1007')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,start_date}','"invalid"') where id=md5('1008')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,start_date}','"2026-12-21T06:00:00Z"') where id=md5('1009')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,end_date}','"2026-12-21T07:45:00Z"') where id=md5('1010')::uuid;
update event_sources set payload=jsonb_set(payload,'{raw,end_date}','"invalid"') where id=md5('1011')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,url}','"https://outxout.com/event/wrong"') where id=md5('1012')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,metadata,source}','"unknown"') where id=md5('1013')::uuid;
update events set field_provenance='{"event_type":{"human_reviewed":true}}' where id=md5('1014')::uuid;
insert into content_revisions values('events',md5('1015')::uuid,'human',array['event_type']);
update event_quality_issues set evidence='{"manual_hold":true}' where id=md5('1016')::uuid;
insert into event_sources select md5('outxout-peer')::uuid,event_id,'qcal','peer','https://qcal.app/event/peer',payload_hash,payload from event_sources where id=md5('1017')::uuid;
update event_sources set payload_hash='invalid' where id=md5('1018')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,sourceId}','"wrong"') where id=md5('1019')::uuid;
update event_sources set payload=jsonb_set(payload,'{normalized,title}','"Wrong"') where id=md5('1020')::uuid;
update events set title='Drag Show and Board Game Night' where id=md5('1021')::uuid;
update event_sources set payload=jsonb_set(jsonb_set(payload,'{raw,event_display_name}','"Drag Show and Board Game Night"'),'{normalized,title}','"Drag Show and Board Game Night"') where id=md5('1021')::uuid;
update event_quality_issues set reviewed_by=md5('human')::uuid where id=md5('1022')::uuid;
update events set duplicate_of_id=md5('1001')::uuid where id=md5('1023')::uuid;
insert into event_sources select md5('outxout-duplicate-source')::uuid,event_id,source_slug,source_entity_id,source_url,payload_hash,payload from event_sources where id=md5('1024')::uuid;
update events set title='Happy Hour + Musical Mondays' where id=md5('1025')::uuid;
update event_sources set payload=jsonb_set(jsonb_set(payload,'{raw,event_display_name}','"Happy Hour + Musical Mondays"'),'{normalized,title}','"Happy Hour + Musical Mondays"') where id=md5('1025')::uuid;
create temporary table outxout_before as select id,to_jsonb(e) snapshot from events e where data_source='outxout';
do $test$ declare result jsonb;begin
 if api_private.source_explicit_event_format('Happy Hour + Musical Mondays') is not null
  or api_private.source_explicit_event_format('Happy Hour & Cabaret') is not null
  or api_private.source_explicit_event_format('Happy Hour and Cabaret') is not null
  or api_private.source_explicit_event_format('Monday Happy Hour') is distinct from 'social'
 then raise exception 'Compound happy-hour format was guessed';end if;
 result:=api_private.reconcile_source_event_formats(100,true);
 if (result->>'corrected_events')::int<>2 then raise exception 'Outxout eligibility guards failed %',result;end if;
 if exists(select 1 from events e join outxout_before b using(id) where to_jsonb(e) is distinct from b.snapshot) then raise exception 'Dry run mutated events';end if;
 result:=api_private.reconcile_source_event_formats(1,false);
 if (result->>'corrected_events')::int<>1 then raise exception 'Batch limit failed %',result;end if;
 result:=api_private.reconcile_source_event_formats(100,false);
 if (result->>'corrected_events')::int<>1 then raise exception 'Remaining eligible occurrence failed %',result;end if;
 if (select event_type from events where id=md5('1001')::uuid)<>'drag'
  or (select event_type from events where id=md5('1002')::uuid)<>'social'
  or exists(select 1 from events where id in(select md5(n::text)::uuid from generate_series(1003,1025)n) and event_type<>'other')
 then raise exception 'Outxout category/hold contract failed';end if;
 if exists(select 1 from events e join outxout_before b using(id) where
  to_jsonb(e)-array['event_type','field_provenance','updated_at'] is distinct from b.snapshot-array['event_type','field_provenance','updated_at'])
 then raise exception 'Unrelated event fields changed';end if;
 if exists(select 1 from event_quality_current where event_id in(md5('1001')::uuid,md5('1002')::uuid)
  and (quality_score<>61 or open_issue_codes<>array['IMAGE_MISSING'])) then raise exception 'Independent finding or score changed';end if;
 if (select count(*) from admin_review_repairs where entity_id in(md5('1001')::uuid,md5('1002')::uuid))<>4 then raise exception 'Missing durable repairs';end if;
 result:=api_private.reconcile_source_event_formats(100,false);
 if (result->>'corrected_events')::int<>0 then raise exception 'Repair not idempotent %',result;end if;
end $test$;
"""
drag_programmes = next((ROOT/'supabase/migrations').glob('*_review_explicit_drag_programmes.sql')).read_text()
drag_programme_checks = """
do $test$ begin
 if exists(select 1 from (values
  ('Weekly Drag Dinner Show','drag'), ('Kingz Drag King Show','drag'),
  ('Diva Royale Drag Queen Brunch','drag'), ('Drag Queen Bingo Brunch','drag'),
  ('Drag Queen Charity Bingo','drag'), ('Drag Queen Game Show at The Highball','drag'),
  ('Dragged Out Drag Competition','drag'), ('Tree House Show & Drag Competitions','drag'),
  ('Draglicious Drag Revue','drag'), ('Saturday Drag Lunch','drag'),
  ('Drag-Queen-Bingo','drag'), ('Drag Queen Show','drag'),
  ('Drag Racing Competition',null), ('Drag Competition and Film Screening',null),
  ('Drag Revue and Book Club',null), ('Happy Hour + Drag Dinner Show',null),
  ('Drag Queen Charity Bingo and Fundraiser Dinner',null), ('Drag Lunchroom',null),
  ('Drag Queen Biography',null), ('Dinner Show',null), ('Queen Brunch',null),
  ('Drag Workshop',null), ('Drag King Showcase',null)
 ) examples(title,expected) where api_private.source_explicit_event_format(title) is distinct from expected)
 then raise exception 'Explicit drag programme or ambiguity boundary changed';end if;
end $test$;
-- Run the same identity, provenance, peer, human-hold and audit fixtures against
-- a newly supported title, including a mixed format that must remain pending.
update events set event_type='other',field_provenance='{}' where id=md5('1001')::uuid;
update event_quality_issues set status='open',resolution=null,resolved_at=null where id=md5('1001')::uuid;
update events set title='Weekly Drag Dinner Show' where id=md5('1001')::uuid;
update event_sources set payload=jsonb_set(jsonb_set(payload,'{raw,event_display_name}','"Weekly Drag Dinner Show"'),'{normalized,title}','"Weekly Drag Dinner Show"') where id=md5('1001')::uuid;
update events set title='Drag King Show and Book Club' where id=md5('1021')::uuid;
update event_sources set payload=jsonb_set(jsonb_set(payload,'{raw,event_display_name}','"Drag King Show and Book Club"'),'{normalized,title}','"Drag King Show and Book Club"') where id=md5('1021')::uuid;
do $test$ declare result jsonb;begin
 result:=api_private.run_review_automatic_resolution(100,true);
 if (result#>>'{source_event_formats,corrected_events}')::int<>1 then raise exception 'New format dry run failed %',result;end if;
 result:=api_private.run_review_automatic_resolution(100,false);
 if (result#>>'{source_event_formats,corrected_events}')::int<>1
  or (select event_type from events where id=md5('1001')::uuid)<>'drag'
  or (select status from event_quality_issues where id=md5('1001')::uuid)<>'resolved'
  or exists(select 1 from events where id in(select md5(n::text)::uuid from generate_series(1003,1025)n) and event_type<>'other')
 then raise exception 'New format repair or refusals failed %',result;end if;
 if exists(select 1 from admin_review_repairs where reason='source_explicit_event_format:v1'
  and previous_value-array['event_type','field_provenance','updated_at'] is distinct from next_value-array['event_type','field_provenance','updated_at'])
 then raise exception 'Protected content changed';end if;
 result:=api_private.run_review_automatic_resolution(100,false);
 if (result#>>'{source_event_formats,corrected_events}')::int<>0 then raise exception 'New formats not idempotent';end if;
end $test$;
"""
fixture_sql = (schema + paths[0].read_text() + checks + title_formats + title_checks + additional_formats
               + title_checks + additional_checks + recurring_formats + title_checks + additional_checks + recurring_checks
               + publisher_formats + title_checks + additional_checks + recurring_checks + publisher_checks
               + outxout_formats + outxout_checks + drag_programmes + title_checks + additional_checks
               + recurring_checks + drag_programme_checks)
if '--temporary-sql' in sys.argv:
 # Hosted fallback when local disk cannot fit initdb. Every fixture and function
 # lives in this transaction's pg_temp namespace; no public DDL or data writes.
 import re
 sql=fixture_sql
 sql=sql.replace('create role anon;create role authenticated;create role service_role;','').replace('create schema api_private;create schema auth;','')
 sql=sql.replace('api_private.','pg_temp.').replace('public.','pg_temp.').replace('auth.uid','pg_temp.fixture_uid')
 sql=sql.replace('create function assert_admin_or_internal','create function pg_temp.assert_admin_or_internal').replace('create function event_quality_findings','create function pg_temp.event_quality_findings')
 sql=re.sub(r'create table ', 'create temporary table ',sql)
 print("begin;set local statement_timeout='30s';"+sql+"select 'temporary fixture tests passed' result;rollback;")
 raise SystemExit(0)
with tempfile.TemporaryDirectory(prefix='qg-source-format-')as tmp:
 data=Path(tmp)/'data'
 subprocess.run([str(PG/'initdb'),'-D',str(data),'-A','trust','--no-locale'],check=True,stdout=subprocess.DEVNULL)
 subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-l',str(Path(tmp)/'postgres.log'),'-o',f'-k {tmp} -p 55499 -c listen_addresses=','-w','start'],check=True,stdout=subprocess.DEVNULL)
 try:
  result=subprocess.run([str(PG/'psql'),'-h',tmp,'-p','55499','-d','postgres','-v','ON_ERROR_STOP=1'],input=fixture_sql,text=True,capture_output=True)
  if result.returncode:raise RuntimeError(result.stderr)
 finally:
  subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-m','fast','-w','stop'],check=True,stdout=subprocess.DEVNULL)
print('PASS: 62 source/ownership cases, 23 drag programme boundaries, dry/bounds/pause/grants, native hook composition, protected content, audit and idempotency')
