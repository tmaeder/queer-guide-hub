-- Reviewed official publisher evidence, 6 December 2026. Run transaction with ROLLBACK first.
-- Programme: https://www.lgbtfilmfest.si/en/program (48 source occurrences, including five date-only online films).
-- Annual overviews are aliases, never programme children. Preserve distinct parade/showtime identities.
begin;
select set_config('app.programme_link_source','live-festival-data-audit-20261206',true);

-- Wrongly crawled related listings from a travel aggregator.
update events set parent_event_id=null, timezone='America/Los_Angeles' where id='65fb52ed-22dc-4aa5-bb64-3d81442eefb3' and parent_event_id='42e3d262-b4f4-4282-b033-803a8e21f373';
update events set parent_event_id=null where id='79e987ff-ccb1-44f2-a7cc-a39b8f82de49' and parent_event_id='42e3d262-b4f4-4282-b033-803a8e21f373';
do $$ declare pair uuid[]; result jsonb; begin
foreach pair slice 1 in array array[
 array['f874fa57-cbfc-4a5c-a99b-0359c9c2ef2f'::uuid,'65fb52ed-22dc-4aa5-bb64-3d81442eefb3'::uuid],
 array['42e3d262-b4f4-4282-b033-803a8e21f373'::uuid,'79e987ff-ccb1-44f2-a7cc-a39b8f82de49'::uuid],
 array['42e3d262-b4f4-4282-b033-803a8e21f373'::uuid,'8255ffc1-b93d-49ae-82ae-ce2d413093bf'::uuid]
] loop
 if exists(select 1 from events where id=pair[2] and duplicate_of_id is null) then
 result:=public._event_merge_core(pair[1],pair[2],null);
 update entity_merge_audit set details=details||jsonb_build_object('review','live-festival-data-audit-20261206','reason','Same annual festival overview; projected dates are not separate programme occurrences','source_url',case when pair[1]='f874fa57-cbfc-4a5c-a99b-0359c9c2ef2f'::uuid then 'https://lapride.org/' else 'https://toscanapride.eu/' end) where id=(result->>'audit_id')::uuid;
 end if;
end loop; end $$;

-- Toscana 2027 date and host city remain unannounced. Keep existing estimated date explicitly projected.
update events set title='Toscana Pride 2027',title_i18n='{}',website='https://toscanapride.eu/',ticket_url=null,date_status='projected',city=null,city_id=null,venue_name=null,latitude=null,longitude=null,needs_attention=true,
 description='Toscana Pride is the itinerant regional Pride of Tuscany. The 2027 date and host city have not been confirmed by the organiser; the displayed date is an estimate.',description_i18n='{}',
 field_provenance=field_provenance||jsonb_build_object('live_audit_20261206',jsonb_build_object('source_url','https://toscanapride.eu/','checked_at',now(),'reason','2026 edition in Grosseto; no organiser confirmation for 2027 date or host city')) where id='42e3d262-b4f4-4282-b033-803a8e21f373';
update festivals set website='https://toscanapride.eu/',name='Toscana Pride',city=null,city_id=null where id='d69a70fd-f9f5-4ea4-96ad-2c97170dcd4f';
update festival_programme_scans set programme_url='https://toscanapride.eu/',pending_urls='{}',visited_urls='{}',lease_until=null,lease_token=null,next_scan_at=now(),last_status='pending',last_result='{"audit":"Removed aggregator recommendations; official organiser only"}' where edition_id='42e3d262-b4f4-4282-b033-803a8e21f373';

-- Festival-wide pass belongs to GayDays, not a projected bingo subevent.
update events set parent_event_id='c80746bf-d51a-408e-a86c-32fb566147a0' where id='57421e59-24de-49b5-8b55-5d74d3c08e5a';
update events set festival_id=null, event_type='other',needs_attention=true,field_provenance=field_provenance||jsonb_build_object('festival_id',jsonb_build_object('source','live-festival-data-audit-20261206','value',null,'source_url','https://www.gaydays.com/eventsandtickets','reason','Individual projected bingo event is not an annual film festival')) where id='5cce72a8-1cc8-426d-be8a-bb30c2b27559';
update festivals set listed=false,unlisted_reason='Individual GayDays bingo event, not a standalone annual festival; reviewed 2026-12-06' where id='be168ac4-3c2f-435e-a3ad-d3e5b62a9042';

update events set website='https://www.lgbtfilmfest.si/en/',timezone='Europe/Ljubljana',date_status='confirmed',field_provenance=field_provenance||jsonb_build_object('live_audit_20261206',jsonb_build_object('source_url','https://www.lgbtfilmfest.si/en/program','checked_at',now(),'reason','Published 42nd edition programme; core dates 7–14 December, with explicitly listed ancillary events')) where id='c12fa036-ff25-4115-8ce0-e521d0b2a05f';

create temporary table reviewed_ljubljana_programme (native_id text,title text,start_date timestamptz,venue_name text,city text,country text,url text,role text,description text) on commit drop;
insert into reviewed_ljubljana_programme values
('scTo394','Press conference','2026-12-01T12:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/394/press-conference','talk','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo381','Short Film Series III.','2026-12-05T19:00:00+01:00','ŠKUC – Cultural Centre Q (Club Tiffany)','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/381/short-film-series-iii','screening','Official 42nd LGBT Film Festival programme. ŠKUC – Cultural Centre Q (Club Tiffany), Ljubljana. End time not published.'),
('scTo382','Short films created during the film workshop','2026-12-06T19:00:00+01:00','ŠKUC – Cultural Centre Q (Club Tiffany)','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/382/short-films-created-during-the-film-workshop','screening','Official 42nd LGBT Film Festival programme. ŠKUC – Cultural Centre Q (Club Tiffany), Ljubljana. End time not published.'),
('scTo383','Kitkatclub: Kinks of Berlin','2026-12-06T19:00:00+01:00','ŠKUC – Cultural Centre Q (Club Tiffany)','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/383/kitkatclub-kinks-of-berlin','screening','Official 42nd LGBT Film Festival programme. ŠKUC – Cultural Centre Q (Club Tiffany), Ljubljana. End time not published.'),
('scTo398','Revelations','2026-12-06T00:00:00Z','ONLINE',null,null,'https://www.lgbtfilmfest.si/en/program/398/revelations','screening','Online film. Official programme lists availability from 6 December 2026 for one week; no start clock or precise closing timestamp published.'),
('scTo399','The Pleasure Dome','2026-12-06T00:00:00Z','ONLINE',null,null,'https://www.lgbtfilmfest.si/en/program/399/the-pleasure-dome','screening','Online film. Official programme lists availability from 6 December 2026 for one week; no start clock or precise closing timestamp published.'),
('scTo400','Parla Italiano','2026-12-06T00:00:00Z','ONLINE',null,null,'https://www.lgbtfilmfest.si/en/program/400/parla-italiano','screening','Online film. Official programme lists availability from 6 December 2026 for one week; no start clock or precise closing timestamp published.'),
('scTo401','Film Copacabana','2026-12-06T00:00:00Z','ONLINE',null,null,'https://www.lgbtfilmfest.si/en/program/401/film-copacabana','screening','Online film. Official programme lists availability from 6 December 2026 for one week; no start clock or precise closing timestamp published.'),
('scTo402','Picumã','2026-12-06T00:00:00Z','ONLINE',null,null,'https://www.lgbtfilmfest.si/en/program/402/picuma','screening','Online film. Official programme lists availability from 6 December 2026 for one week; no start clock or precise closing timestamp published.'),
('scTo355','Official Opening of 42nd LGBT Film Fest','2026-12-07T20:00:00+01:00','Kinodvor','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/355/official-opening-of-42nd-lgbt-film-fest','other','Official 42nd LGBT Film Festival programme. Kinodvor, Ljubljana. End time not published.'),
('scTo356','Bal des folles: Une étude archivistique','2026-12-07T20:00:00+01:00','Kinodvor','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/356/bal-des-folles-une-etude-archivistique','screening','Official 42nd LGBT Film Festival programme. Kinodvor, Ljubljana. End time not published.'),
('scTo357','Maspalomas','2026-12-07T20:00:00+01:00','Kinodvor','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/357/maspalomas','screening','Official 42nd LGBT Film Festival programme. Kinodvor, Ljubljana. End time not published.'),
('scTo385','Bouchra','2026-12-07T21:00:00+01:00','Cinema Ariston, Viale Romolo Gessi 14, Trieste','Trieste','IT','https://www.lgbtfilmfest.si/en/program/385/bouchra','screening','Official 42nd LGBT Film Festival programme. Cinema Ariston, Viale Romolo Gessi 14, Trieste, Trieste. End time not published.'),
('scTo358','Escape to Life - The Erika and Klaus Mann Story','2026-12-08T17:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/358/escape-to-life-the-erika-and-klaus-mann-story','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo359','We’ll Find Happiness','2026-12-08T19:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/359/well-find-happiness','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo386','We’ll Find Happiness','2026-12-08T19:00:00+01:00','Cinema Ariston, Viale Romolo Gessi 14, Trieste','Trieste','IT','https://www.lgbtfilmfest.si/en/program/386/well-find-happiness','screening','Official 42nd LGBT Film Festival programme. Cinema Ariston, Viale Romolo Gessi 14, Trieste, Trieste. End time not published.'),
('scTo387','Newborn','2026-12-08T20:00:00+01:00','IntimniKino, GT22, Glavni trg 22, Maribor','Maribor','SI','https://www.lgbtfilmfest.si/en/program/387/newborn','screening','Official 42nd LGBT Film Festival programme. IntimniKino, GT22, Glavni trg 22, Maribor, Maribor. End time not published.'),
('scTo360','Whisperings of the Moon','2026-12-08T21:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/360/whisperings-of-the-moon','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo361','Tell Me That You Love Me','2026-12-09T18:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/361/tell-me-that-you-love-me','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo384','Nepela','2026-12-09T18:00:00+01:00','AGRFT, Aškerčeva 5','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/384/nepela','screening','Official 42nd LGBT Film Festival programme. AGRFT, Aškerčeva 5, Ljubljana. End time not published.'),
('scTo362','Brazilian Short Film Series','2026-12-09T20:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/362/brazilian-short-film-series','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo388','Lovers','2026-12-09T20:00:00+01:00','Intimni Kino, GT22, Glavni trg 22, Maribor','Maribor','SI','https://www.lgbtfilmfest.si/en/program/388/lovers','screening','Official 42nd LGBT Film Festival programme. Intimni Kino, GT22, Glavni trg 22, Maribor, Maribor. End time not published.'),
('scTo363','Newborn','2026-12-10T16:45:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/363/newborn','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo390','Teenage Sex and Death at Camp Miasma','2026-12-10T19:00:00+01:00','Film Theatre Idria','Idrija','SI','https://www.lgbtfilmfest.si/en/program/390/teenage-sex-and-death-at-camp-miasma','screening','Official 42nd LGBT Film Festival programme. Film Theatre Idria, Idrija. End time not published.'),
('scTo364','Rose','2026-12-10T19:15:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/364/rose','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo391','Second Nature','2026-12-10T20:00:00+01:00','MKSMC Botegin, Glagoljaška 4, Koper','Koper','SI','https://www.lgbtfilmfest.si/en/program/391/second-nature','screening','Official 42nd LGBT Film Festival programme. MKSMC Botegin, Glagoljaška 4, Koper, Koper. End time not published.'),
('scTo365','Montreal, My Beautiful','2026-12-10T21:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/365/montreal-my-beautiful','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo366','Barbara Forever','2026-12-11T17:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/366/barbara-forever','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo367','No Rest for the Wicked','2026-12-11T19:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/367/no-rest-for-the-wicked','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo392','Rose','2026-12-11T20:00:00+01:00','MKSMC Botegin, Glagoljaška 4, Koper','Koper','SI','https://www.lgbtfilmfest.si/en/program/392/rose','screening','Official 42nd LGBT Film Festival programme. MKSMC Botegin, Glagoljaška 4, Koper, Koper. End time not published.'),
('scTo368','Red','2026-12-11T21:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/368/red','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo369','Teenage Sex and Death at Camp Miasma','2026-12-11T21:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/369/teenage-sex-and-death-at-camp-miasma','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo370','Mineshaft: The Cruising Murders','2026-12-12T17:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/370/mineshaft-the-cruising-murders','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo371','Lovers','2026-12-12T18:45:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/371/lovers','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo395','An Exchange of Poetics: Slovenian and Catalan LGBT Literature','2026-12-12T19:30:00+01:00','Cankarjev dom','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/395/an-exchange-of-poetics-slovenian-and-catalan-lgbt-literature','talk','Official 42nd LGBT Film Festival programme. Cankarjev dom, Ljubljana. End time not published.'),
('scTo393','Teenage Sex and Death at Camp Miasma','2026-12-12T20:00:00+01:00','MKSMC Botegin, Glagoljaška 4, Koper','Koper','SI','https://www.lgbtfilmfest.si/en/program/393/teenage-sex-and-death-at-camp-miasma','screening','Official 42nd LGBT Film Festival programme. MKSMC Botegin, Glagoljaška 4, Koper, Koper. End time not published.'),
('scTo372','Queerness Through the Ages','2026-12-12T21:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/372/queerness-through-the-ages','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo396','K4 Roza - Closing Party of the 42nd LGBT Film Festival','2026-12-12T23:00:00+01:00','Club K4','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/396/k4-roza-closing-party-of-the-42nd-lgbt-film-festival','party','Official 42nd LGBT Film Festival programme. Club K4, Ljubljana. End time not published.'),
('scTo373','Short Film Series I.','2026-12-13T16:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/373/short-film-series-i','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo374','Perro perro','2026-12-13T18:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/374/perro-perro','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo389','Escape to Life - The Erika and Klaus Mann Story','2026-12-13T20:00:00+01:00','Intimni Kino, GT22, Glavni trg 22, Maribor','Maribor','SI','https://www.lgbtfilmfest.si/en/program/389/escape-to-life-the-erika-and-klaus-mann-story','screening','Official 42nd LGBT Film Festival programme. Intimni Kino, GT22, Glavni trg 22, Maribor, Maribor. End time not published.'),
('scTo375','Announcement of the International Jury''s Award','2026-12-13T20:15:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/375/announcement-of-the-international-jurys-award','award','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo376','Bouchra','2026-12-13T20:15:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/376/bouchra','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo377','Second Nature','2026-12-14T17:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/377/second-nature','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo378','Cruising','2026-12-14T18:45:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/378/cruising','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo380','Parking Lot Prince','2026-12-14T18:45:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/380/parking-lot-prince','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo379','Short Film Series II.','2026-12-14T21:00:00+01:00','Slovenian Cinematheque','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/379/short-film-series-ii','screening','Official 42nd LGBT Film Festival programme. Slovenian Cinematheque, Ljubljana. End time not published.'),
('scTo397','Traditional Lambda reading','2026-12-22T20:00:00+01:00','Škuc Gallery','Ljubljana','SI','https://www.lgbtfilmfest.si/en/program/397/traditional-lambda-reading','talk','Official 42nd LGBT Film Festival programme. Škuc Gallery, Ljubljana. End time not published.');
insert into events(title,event_type,start_date,end_date,venue_name,city,country,website,parent_event_id,programme_role,programme_official,timezone,data_source,external_id,slug,date_status,description,field_provenance)
select p.title,case when role='screening' then 'film' else 'other' end,p.start_date,null,p.venue_name,p.city,p.country,p.url,'c12fa036-ff25-4115-8ce0-e521d0b2a05f',p.role,true,'Europe/Ljubljana','festival-programme','c12fa036-ff25-4115-8ce0-e521d0b2a05f|native|'||p.native_id,'ljubljana-2026-'||lower(p.native_id),'confirmed',p.description,
 jsonb_build_object('start_date',jsonb_build_object('source',p.url,'precision',case when p.venue_name='ONLINE' then 'day' else 'datetime' end,'time_status',case when p.venue_name='ONLINE' then 'pending' else 'confirmed' end)) || jsonb_build_object('live_audit_20261206',jsonb_build_object('source_url',p.url,'programme_url','https://www.lgbtfilmfest.si/en/program','native_id',p.native_id,'date_precision',case when p.venue_name='ONLINE' then 'day' else 'datetime' end,'checked_at',now(),'method','reviewed-official-programme'))
from reviewed_ljubljana_programme p
where not exists(select 1 from events e where e.data_source='festival-programme' and e.external_id='c12fa036-ff25-4115-8ce0-e521d0b2a05f|native|'||p.native_id);
update events e set country_id=co.id,city_id=c.id
from reviewed_ljubljana_programme p
join countries co on co.code=p.country
left join cities c on c.country_id=co.id and c.name=p.city
where e.external_id='c12fa036-ff25-4115-8ce0-e521d0b2a05f|native|'||p.native_id and e.data_source='festival-programme';
insert into event_sources(event_id,source_slug,source_entity_id,source_url,payload,payload_hash,is_primary)
select e.id,'festival-programme',e.external_id,p.url,to_jsonb(p),md5(to_jsonb(p)::text),true from reviewed_ljubljana_programme p join events e on e.external_id='c12fa036-ff25-4115-8ce0-e521d0b2a05f|native|'||p.native_id and e.data_source='festival-programme'
where not exists(select 1 from event_sources s where s.event_id=e.id and s.source_slug='festival-programme' and s.source_entity_id=e.external_id);
update festival_programme_scans set programme_url='https://www.lgbtfilmfest.si/en/program',pending_urls='{}',visited_urls=array['https://www.lgbtfilmfest.si/en/program'],lease_until=null,lease_token=null,last_scanned_at=now(),next_scan_at=now()+interval '1 day',last_status='scanned',last_result=jsonb_build_object('audit','live-festival-data-audit-20261206','reviewed_occurrences',48,'timed_physical',43,'date_only_online',5,'programme_coverage','reviewed-published-list') where edition_id='c12fa036-ff25-4115-8ce0-e521d0b2a05f';

do $$ begin
 if (select count(*) from events where parent_event_id='c12fa036-ff25-4115-8ce0-e521d0b2a05f' and duplicate_of_id is null)<>48 then raise exception 'Expected 48 Ljubljana occurrences';end if;
 if (select programme_size from events where id='c12fa036-ff25-4115-8ce0-e521d0b2a05f')<>48 then raise exception 'Programme count drift';end if;
 if (select count(*) from events where parent_event_id='c12fa036-ff25-4115-8ce0-e521d0b2a05f' and city='Trieste' and country='IT')<>2 then raise exception 'Cross-border screenings lost';end if;
 if (select count(*) from events where parent_event_id='c12fa036-ff25-4115-8ce0-e521d0b2a05f' and venue_name='ONLINE' and end_date is null and extract(hour from start_date at time zone 'UTC')=0)<>5 then raise exception 'Online clocks invented';end if;
 if exists(select 1 from events where parent_event_id='42e3d262-b4f4-4282-b033-803a8e21f373' and duplicate_of_id is null) then raise exception 'Bogus Toscana children remain';end if;
 if not exists(select 1 from events where id='57421e59-24de-49b5-8b55-5d74d3c08e5a' and parent_event_id='c80746bf-d51a-408e-a86c-32fb566147a0') then raise exception 'Pass reparent failed';end if;
 if exists(select 1 from events where id in ('65fb52ed-22dc-4aa5-bb64-3d81442eefb3','79e987ff-ccb1-44f2-a7cc-a39b8f82de49','8255ffc1-b93d-49ae-82ae-ce2d413093bf') and duplicate_of_id is null) then raise exception 'Overview duplicates remain';end if;
end $$;
commit;
-- Booking window is not an annual festival. Source checked live 2026-12-06:
-- https://qcal.app/event/the-pride-aftershow-for-black-gay-men-booking-event-miami-fl-us
begin;
do $$ begin
 if exists(select 1 from events where parent_event_id='bc205e63-2aeb-4b50-9dde-250e48eb8422' and duplicate_of_id is null) then raise exception 'Unexpected programme children';end if;
end $$;
update events set festival_id=null,event_type='other',field_provenance=field_provenance||jsonb_build_object('festival_id',jsonb_build_object('source','live-festival-data-audit-20261206','value',null,'source_url','https://qcal.app/event/the-pride-aftershow-for-black-gay-men-booking-event-miami-fl-us','reason','November–December booking promotion for July 2027 cruise, not festival edition','checked_at',now())) where id='bc205e63-2aeb-4b50-9dde-250e48eb8422';
update festivals set listed=false,unlisted_reason='Cruise booking promotion, not annual festival; source reviewed 2026-12-06' where id='72b43a5b-db9a-442c-957e-c96cc91d3ea3';
do $$ begin
 if exists(select 1 from festivals where id='72b43a5b-db9a-442c-957e-c96cc91d3ea3' and listed) then raise exception 'Booking promotion still listed as festival';end if;
 if exists(select 1 from events where id='bc205e63-2aeb-4b50-9dde-250e48eb8422' and (festival_id is not null or event_type<>'other')) then raise exception 'Booking event misclassified';end if;
end $$;
commit;
