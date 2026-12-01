-- Hong Kong and Puerto Rico places carry their own country (owner decision 2026-12-01).
--
-- Five cities sat in "Needs you" because their country was the parent (CN / US) while the
-- coordinate polygon says HK / PR. The site already lists HK (3 cities) and PR (35) as
-- countries, so the parent assignment was the odd one out. Repaired through
-- apply_city_country_repair, which also re-propagates country and safety gating to the
-- cities' venues, then re-verified so their geography cases close.
set local lock_timeout='5s';

-- Three venues in these cities were merged by name only (bulk pass, 2026-05-09, no audit row)
-- with same-name venues in other countries, which blocks the country move
-- (assert_place_duplicate_country). They are different places, so the merge is undone:
--   FLM (Sheung Wan)          was a duplicate of FLM (Paris)
--   Soul Cafe (Constanța, RO)  was a duplicate of Soul Cafe (Mong Kok)
--   Timothy's (Ontario, CA, US) was a duplicate of Timothy's (Mong Kok)
update public.venues set duplicate_of_id = null, updated_at = now()
 where (id, duplicate_of_id) in (
  ('043fbfbd-30f7-4c84-933c-1daa7a4a5b00'::uuid, '63d3aae4-d787-4dc4-9110-1e8926dcfb28'::uuid),
  ('40b80826-f1b6-455e-824c-9efa2cfd747d'::uuid, '50b4af55-c3fa-4269-932c-0bedaf5da300'::uuid),
  ('ec4d6590-51a9-4165-ae0b-57011c08cf4f'::uuid, '641d9b1f-41e6-4b04-9621-005abf8a2eab'::uuid));

do $fix$
declare r record; v_country uuid;
begin
 for r in select * from (values
   ('0f9d2f6a-341a-417f-b1bb-f4241580cd49'::uuid,'HK','CN'), -- Central
   ('1563b130-b346-4672-84f1-7a3f823b9676'::uuid,'HK','CN'), -- Sheung Wan
   ('f0d2d8ad-b62f-464d-81aa-715761de54c9'::uuid,'HK','CN'), -- Mong Kok
   ('1a6e8506-86a6-4de7-98df-721bdbd34cab'::uuid,'PR','US'), -- Hatillo
   ('9242c118-b0bb-4a11-9728-1c36b91952ab'::uuid,'PR','US')  -- Río Piedras
  ) t(city_id, to_code, from_code)
 loop
  select id into v_country from public.countries where code = r.to_code and duplicate_of_id is null;
  -- Only while still on the parent: a later correction wins.
  if exists(select 1 from public.cities c join public.countries co on co.id=c.country_id
            where c.id = r.city_id and co.code = r.from_code) then
   perform public.apply_city_country_repair(r.city_id, v_country,
     jsonb_build_object('source','owner_rule:territory_own_country','rule','HK and PR places carry their own country','from',r.from_code));
   perform public.geo_cms_verify(r.city_id);
  end if;
 end loop;
end $fix$;

do $verify$ begin
 if exists(select 1 from public.cities c join public.countries co on co.id=c.country_id
           where c.id in ('0f9d2f6a-341a-417f-b1bb-f4241580cd49','1563b130-b346-4672-84f1-7a3f823b9676','f0d2d8ad-b62f-464d-81aa-715761de54c9',
                          '1a6e8506-86a6-4de7-98df-721bdbd34cab','9242c118-b0bb-4a11-9728-1c36b91952ab')
             and co.code in ('CN','US')) then
  raise exception 'HK/PR cities still on the parent country'; end if;
end $verify$;
