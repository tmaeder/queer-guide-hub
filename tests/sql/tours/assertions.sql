begin;
do $$ begin
 if (select count(*) from tour_departures) <> 822 then raise exception 'Expected 822 source records'; end if;
 if (select count(*) from tour_departures where starts_on is not null) <> 470 then raise exception 'Expected 470 dated departures'; end if;
 if exists(select 1 from tour_departures t join events e on e.id=t.event_id where t.tour_type <> 'cruise' and e.event_type <> 'tour') then raise exception 'Tour type lost at write gate'; end if;
 if exists(select 1 from tour_departures where starts_on is not null and organization_id is null) then raise exception 'Operator organization missing'; end if;
 if (select count(*) from events) <> 470 then raise exception 'Cruise reused, not duplicated'; end if;
 if (select start_date::date from events where slug='existing-mekong-cruise') <> date '2027-02-20' then raise exception 'Cruise sailing dates changed'; end if;
 if (select starts_on from tour_departures where source_key='out-adventures:48706') <> date '2027-02-17' then raise exception 'Full package dates lost'; end if;
 if (select total from jsonb_to_record(list_tours('{}','2026-12-15')) as x(total int)) <> 822 then raise exception 'List missing tours'; end if;
 if jsonb_array_length(list_tours('{}','2026-12-15',12,0)->'items') <> 12 then raise exception 'Pagination missing'; end if;
 if list_tours('{}','2026-12-15',12,0)->'items'->0->>'id' = list_tours('{}','2026-12-15',12,12)->'items'->0->>'id' then raise exception 'Pages overlap'; end if;
 if (list_tours('{"operator":"EveryQueer"}','2026-12-15')->>'total')::int <> 7 then raise exception 'Operator filter failed'; end if;
 if (list_tours('{"month":"2028-04","operator":"EveryQueer"}','2026-12-15')->>'total')::int <> 1 then raise exception 'Month-only announcement missing'; end if;
 if (list_tours('{"type":"travel_guide"}','2026-12-15')->'items'->0->>'event_id') is not null then raise exception 'Guide invented calendar event'; end if;
 if (list_tours('{"available":true,"operator":"EveryQueer"}','2026-12-15')->>'total')::int <> 0 then raise exception 'Waitlists counted as on sale'; end if;
 if (list_tours('{"when":"past"}','2026-12-15')->>'total')::int <> 0 then raise exception 'Upcoming trips in archive'; end if;
 if (list_tours('{"q":"Lapland","operator":"Queer Connect Travel"}','2026-12-15')->>'total')::int <> 1 then raise exception 'Search failed'; end if;
end $$;
do $$ begin
 if (select count(*) from tour_departures where image_url is not null and image_metadata->>'kind' in ('trip','destination')) <> 822 then raise exception 'Photo coverage incomplete'; end if;
 if exists(select 1 from tour_departures where nullif(image_metadata->>'credit','') is null or nullif(image_metadata->>'source_url','') is null) then raise exception 'Photo provenance missing'; end if;
 if exists(select 1 from tour_departures where description='') then raise exception 'Localized description source missing'; end if;
 if exists(select 1 from tour_departures where title ilike '%Plätze%') then raise exception 'German availability in English title'; end if;
 if (select title from tour_departures where source_key='mygaytour:tour/viaggio-gruppo-gay-cina-2027') <> 'China'
  or (select title from tour_departures where source_key='mygaytour:tour/weekend-donne-queer-atene') <> 'Queer Women’s Weekend in Athens'
  or (select title from tour_departures where source_key='mygaytour:tour/fin-de-semaine-gay-lisbonne') <> '25–27 June 2027 • Gay Weekend in Lisbon'
 then raise exception 'Non-English source title in English catalogue'; end if;
 if (select title_i18n->>'it' from tour_departures where source_key='mygaytour:tour/viaggio-gruppo-gay-cina-2027') <> 'CINA'
 then raise exception 'Original Italian title lost'; end if;
 if exists(select 1 from tour_departures t join events e on e.id=t.event_id where t.source_key='mygaytour:tour/viaggio-gruppo-gay-cina-2027' and e.title not in(t.title,t.source_name||': '||t.title))
 then raise exception 'Native calendar kept non-English source title'; end if;
 if exists(select 1 from tour_departures t join events e on e.id=t.event_id where e.data_source='trips-tours' and e.title not in(t.title,t.source_name||': '||t.title) and e.title in(t.title_i18n->>'de',t.source_name||': '||(t.title_i18n->>'de')))
 then raise exception 'Native calendar kept German source title'; end if;
 if (select count(*) from i18n_translation_targets where table_name='tour_departures') <> 20 then raise exception 'Translation pipeline targets missing'; end if;
 perform public.merge_i18n_translation('tour_departures',(select id from tour_departures limit 1),'description','de','Deutsche Beschreibung');
 if not exists(select 1 from tour_departures where description_i18n->>'de'='Deutsche Beschreibung') then raise exception 'Translation write failed'; end if;
 begin
  perform public.merge_i18n_translation('tour_departures',(select id from tour_departures limit 1),'source_url','de','bad');
  raise exception 'Unsafe translation field accepted';
 exception when invalid_parameter_value then null; end;
end $$;
do $$ declare target uuid; proposal uuid; source text; outcome jsonb; before_row jsonb; begin
 if has_function_privilege('anon','public.auto_apply_ai_translation(uuid)','execute')
  or has_function_privilege('authenticated','public.auto_apply_ai_translation(uuid)','execute') then raise exception 'Public translation application allowed'; end if;
 select id,title,to_jsonb(t) into target,source,before_row from public.tour_departures t where source_key='out-adventures:45531';
 insert into public.ai_suggestions(entity_type,entity_id,proposed_value,current_value)
 values('tour_departures',target,jsonb_build_object('field','title','value','Testreise'),jsonb_build_object('value',source)) returning id into proposal;
 outcome:=public.auto_apply_ai_translation(proposal);
 if outcome->>'status'<>'applied' or (select title_i18n->>'de' from public.tour_departures where id=target) is distinct from 'Testreise'
  or (select to_jsonb(t)-'title_i18n' from public.tour_departures t where id=target) is distinct from before_row-'title_i18n'
 then raise exception 'Guarded tour translation failed: %',outcome; end if;
 select description into source from public.tour_departures where id=target;
 insert into public.ai_suggestions(entity_type,entity_id,proposed_value,current_value)
 values('tour_departures',target,'{"field":"description","value":"Stale translation"}',jsonb_build_object('value',source)) returning id into proposal;
 update public.tour_departures set summary=summary || ' Updated.' where id=target;
 outcome:=public.auto_apply_ai_translation(proposal);
 if outcome->>'status'<>'superseded' then raise exception 'Stale translation replaced edited source'; end if;
end $$;
update public.tour_departures set title_i18n=title_i18n || '{"metadata_only_key":"Übersetzte Suchprobe"}'::jsonb
where id=(select id from public.tour_departures limit 1);
do $$ begin
 if (list_tours('{"q":"metadata_only_key"}','2026-12-15')->>'total')::int <> 0 then raise exception 'Locale metadata leaked into search'; end if;
 if (list_tours('{"q":"Suchprobe"}','2026-12-15')->>'total')::int <> 1 then raise exception 'Translated title search failed'; end if;
end $$;
update public.tour_departures set summary='Updated tour details.' where id=(select id from public.tour_departures limit 1);
do $$ begin
 if not exists(select 1 from public.tour_departures where description like 'Updated tour details.%' and description_i18n='{}'::jsonb) then raise exception 'Source edit kept stale translations'; end if;
end $$;
update public.tour_departures set title_i18n='{"de":"Alter Titel"}'::jsonb where id=(select id from public.tour_departures limit 1);
update public.tour_departures set title=title || ' revised' where id=(select id from public.tour_departures limit 1);
do $$ begin
 if exists(select 1 from public.tour_departures where title like '% revised' and title_i18n<>'{}'::jsonb) then raise exception 'Title edit kept stale translations'; end if;
end $$;
-- Both the satellite and list must inherit parent RLS. Hide one public record,
-- one unreviewed event, and one safety-gated event.
update tour_departures set published=false where source_key='pink-alpine:gayreise-nepal-und-bhutan:2027-04-30';
update events set review_status='hold' where external_id='out-adventures:50714';
update events set safety_gated=true where external_id='out-adventures:50716';
set local role anon;
do $$ begin
 if (list_tours('{}','2026-12-15')->>'total')::int <> 819 then raise exception 'Anonymous list leaks hidden rows'; end if;
 if (select count(*) from tour_departures) <> 819 then raise exception 'Anonymous satellite leaks hidden rows'; end if;
 begin
  update tour_departures set published=false;
  raise exception 'Anonymous write succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ declare touched int; begin
 update tour_departures set published=false where source_key='out-adventures:45531';
 get diagnostics touched=row_count;
 if touched <> 0 then raise exception 'Non-admin write succeeded'; end if;
end $$;
select set_config('qg.test_admin','true',true);
do $$ declare touched int; begin
 update tour_departures set published=false where source_key='out-adventures:45531';
 get diagnostics touched=row_count;
 if touched <> 1 then raise exception 'Admin cannot maintain tour'; end if;
end $$;
reset role;
rollback;
