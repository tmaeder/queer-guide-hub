-- "Curacao" was stored as a city in the Netherlands. It is a country with its own page; its city is
-- Willemstad. Checked one by one on 2026-12-26:
--   Get Wet Weekend Meet & Greet    Hotel 't Klooster, Willemstad
--   Get White Illumination Party    G-Lounge "in downtown Punda", the centre of Willemstad
--   Sandals Royal Curacao           the operator gives Willemstad as its address
--   Curaçao Carnival                had no city; its parades are in Willemstad
-- The empty row is then archived (reversible with unarchive_city).
do $fix$
declare v_from uuid; v_to uuid; v_res jsonb;
begin
 perform set_config('app.actor','migration:99991798315358_curacao_to_willemstad',true);
 select id into v_to from public.cities where wikidata_qid='Q132679' and duplicate_of_id is null;
 select id into v_from from public.cities where slug='curacao' and duplicate_of_id is null
  and country_id=(select id from public.countries where code='NL');
 if v_to is null or v_from is null then raise notice 'Curacao: nothing to do';return;end if;

 update public.venues set city_id=v_to,city='Willemstad' where id='e7d34db0-8635-4592-8b38-2124301f9091' and city_id=v_from;
 update public.events set city_id=v_to,city='Willemstad'
  where id in('e080ebbf-cc44-4ffa-83f2-4612ccc4b37d','fcef20ef-d4a6-4c26-bfde-182e30eb866a') and city_id=v_from;
 update public.events set city_id=v_to,city='Willemstad' where id='447b8ed8-233a-48a1-8c09-8eaadf57cc83' and city_id is null;

 if exists(select 1 from public.venues where city_id=v_from) or exists(select 1 from public.events where city_id=v_from) then
  raise notice 'Curacao still has content and is not archived';return;end if;
 v_res:=public.archive_city_as_nonplace(v_from,'country_not_city','{"by":"migration:99991798315358"}');
 if not coalesce((v_res->>'ok')::boolean,false) then raise exception 'archive failed: %',v_res;end if;
end $fix$;
