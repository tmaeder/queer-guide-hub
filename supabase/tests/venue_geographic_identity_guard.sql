begin;
create temp table geographic_staging_test (
 id integer generated always as identity,
 target_table text default 'venues', source_name text default 'lavenderatlas', source_entity_id text,
 raw_data jsonb default '{}', normalized_data jsonb default '{}',
 disposition text default 'pending', ai_validation_status text default 'pending',
 review_status text default 'auto', error_message text
);
create trigger geographic_staging_test before insert or update of raw_data,normalized_data,target_table,source_name
on geographic_staging_test for each row execute function api_private.guard_geographic_venue_staging();

create temp table geographic_venue_test (
 enrichment_status jsonb, review_status text, seo_indexable boolean
);
create trigger geographic_venue_test before insert or update on geographic_venue_test
for each row execute function api_private.preserve_confirmed_nonvenue();

do $tests$
declare r record; result boolean; test_id integer;
begin
 if not api_private.source_record_is_geographic_area('nude-places',
  '{"name":"Japan","country":"Japan","wiki_title":"Japan","description":"Some public hot spring baths in Japan allow mixed gender nudity."}') then
  raise exception 'National overview allowed as venue';
 end if;
 if api_private.source_record_is_geographic_area('nude-places',
  '{"name":"Palestine","country":"United States","wiki_title":"Palestine, Texas","description":"Purple Peacock Resort in Palestine"}') then
  raise exception 'Named resort misclassified as country summary';
 end if;
 for r in select * from (values
  ('Soho','London''s historic gay village, with bars and clubs.',true),
  ('Fitzroy','Melbourne''s inner-northern suburb, home to queer venues.',true),
  ('Gaixample','Barcelona''s LGBTQ+ district in Eixample.',true),
  ('The George Dublin','A fixture on South Great George''s Street since 1985, a multi-room venue.',false),
  ('Red Gate Gallery','A gay-owned contemporary art gallery in the 798 district.',false),
  ('Hares & Hyenas','Queer bookshop on Fitzroy Street in St Kilda.',false),
  ('Castro Theatre','Historic movie palace on Castro Street.',false),
  ('Rainbow Honor Walk','Bronze sidewalk plaques along Castro Street.',false),
  ('Ipanema Beach (Posto 9)','The stretch of Ipanema beach near Posto 9.',false),
  ('Harvey Milk Plaza','Public plaza at the Castro Street station.',false),
  ('The LGBTQ+ Queen Bee','An LGBTQ+ landmark in Manchester''s Gay Village.',false)
 ) fixtures(name,description,expected) loop
  result := api_private.source_record_is_geographic_area('lavenderatlas',
   jsonb_build_object('name',r.name,'description',r.description,'categories',jsonb_build_array('landmarks-history')));
  if result is distinct from r.expected then raise exception 'Classification failed: %',r.name; end if;
 end loop;
 if api_private.source_record_is_geographic_area('lavenderatlas',
  '{"name":"District Bar","categories":["bars"],"description":"Bar in a gay district."}') then
  raise exception 'Venue category misclassified';
 end if;
 if api_private.source_record_is_geographic_area('wikipedia',
  '{"name":"Stonewall Inn","source_url":"https://en.wikipedia.org/wiki/Stonewall_Inn"}') then
  raise exception 'Individual venue article misclassified';
 end if;

 insert into geographic_staging_test(raw_data,normalized_data) values
 ('{"name":"Soho","categories":["landmarks-history"],"description":"London gay village."}',
  '{"name":"Soho","category":"outdoor","location":{"city":"London"}}') returning id into test_id;
 if not exists(select 1 from geographic_staging_test where id=test_id
  and ai_validation_status='needs_review' and review_status='pending_review'
  and normalized_data#>>'{metadata,geographic_area_candidate}'='source_describes_geographic_area') then
  raise exception 'District bypassed review';
 end if;
 -- An explicit reviewer decision remains possible without changing source evidence.
 update geographic_staging_test set review_status='approved' where id=test_id;
 if not exists(select 1 from geographic_staging_test where id=test_id and review_status='approved') then
  raise exception 'Explicit review was overwritten';
 end if;

 insert into geographic_staging_test(source_name,raw_data,normalized_data) values
 ('wikipedia','{"name":"Asbury Park","source_url":"https://en.wikipedia.org/wiki/List_of_gay_villages"}',
  '{"name":"Asbury Park","category":"outdoor"}');
 if not exists(select 1 from geographic_staging_test where source_name='wikipedia' and disposition='rejected') then
  raise exception 'Village list allowed as venue';
 end if;

 insert into geographic_staging_test(source_name,normalized_data) values
 ('test','{"name":"Austria","category":"other","location":{},"contacts":{},"tags":["mixed"]}') returning id into test_id;
 if not exists(select 1 from geographic_staging_test where id=test_id and review_status='pending_review'
  and normalized_data#>>'{metadata,geographic_area_candidate}'='matches_country_name') then
  raise exception 'Bare country not held';
 end if;
 insert into geographic_staging_test(source_name,normalized_data) values
 ('test','{"name":"Puerto Rico","category":"restaurant","location":{"address":"Calle de Chinchilla 2"}}')
 returning id into test_id;
 if not exists(select 1 from geographic_staging_test where id=test_id and review_status='auto') then
  raise exception 'Real country-named restaurant held';
 end if;

 insert into geographic_staging_test(target_table,raw_data,normalized_data) values
 ('events','{"name":"Soho","categories":["landmarks-history"],"description":"A gay village."}','{}')
 returning id into test_id;
 if not exists(select 1 from geographic_staging_test where id=test_id and review_status='auto') then
  raise exception 'Event import changed';
 end if;
 insert into geographic_staging_test(disposition,raw_data,normalized_data) values
 ('inserted','{"name":"Soho","categories":["landmarks-history"],"description":"A gay village."}','{}')
 returning id into test_id;
 if not exists(select 1 from geographic_staging_test where id=test_id and review_status='auto' and disposition='inserted') then
  raise exception 'Historical receipt changed';
 end if;

 insert into geographic_venue_test values ('{"nonvenue_candidate":{"status":"confirmed"}}','approved',true);
 update geographic_venue_test set review_status='approved',seo_indexable=true;
 if exists(select 1 from geographic_venue_test where review_status<>'archived' or seo_indexable) then
  raise exception 'Confirmed nonvenue republished';
 end if;
 update geographic_venue_test set enrichment_status='{"nonvenue_candidate":{"status":"rejected"}}',review_status='pending';
 if not exists(select 1 from geographic_venue_test where review_status='pending') then
  raise exception 'Explicit restoration blocked';
 end if;
end $tests$;
rollback;

