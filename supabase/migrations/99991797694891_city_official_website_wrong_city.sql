-- 17 cities carried ANOTHER city's official website, found by grouping cities
-- that share one official_website under different names and reading each pair
-- (2026-12-19). Typical shape: a short or ambiguous name matched to a larger
-- namesake: Brick -> newarknj.gov, Par -> paris.fr, Kos -> koszalin.pl,
-- Glendo -> Glendora, Murphys -> murphysboro.com, Löhne -> lohne.de (Lohne,
-- Oldenburg). Pairs that legitimately share a site (a district or village and
-- its municipality, or one city under two names) are left alone.
--
-- The website is cleared and the removed value recorded on the row. The seven
-- that also carry a wikidata_qid are flagged needs_attention: the identifier
-- may name the other city too (Brick's Q25395), so their other facts need a
-- review. Identifiers are not changed here.

with wrong(id, url) as (values
  ('629762db-cd3f-4181-90d3-717f26ae9af2'::uuid, 'https://www.newarknj.gov/'),
  ('c24f8f51-e0b2-41e6-9913-78900dd525c0'::uuid, 'http://www.caxias.rs.gov.br/'),
  ('0fa2009f-a61c-489f-97fd-6e82cfc00b18'::uuid, 'https://www.stadt-koeln.de/'),
  ('58eb552e-5747-4adf-b8c7-e0818c924d02'::uuid, 'https://sf.gov/'),
  ('66afe0af-585c-4d71-8786-d9a46a6450c1'::uuid, 'http://www.ci.glendora.ca.us'),
  ('b9ba977b-7748-42b3-bec6-54885bd939a8'::uuid, 'http://www.guaratingueta.sp.gov.br'),
  ('76cea6fe-9805-44a1-a329-b1291ab08eed'::uuid, 'https://www.schoenberg.de/'),
  ('fcd5501f-5298-4c51-b584-18742ea67c62'::uuid, 'https://www.koszalin.pl/'),
  ('c28049f3-239f-4079-a20b-be2f5c659185'::uuid, 'https://city-adm.lviv.ua/'),
  ('0976b8f6-d223-472b-8118-473b95b378f8'::uuid, 'https://www.lohne.de/'),
  ('5d40f1eb-7e9c-4aee-95bd-431d9e675bdf'::uuid, 'https://www.marquettelezlille.fr/'),
  ('07d76f21-ac31-48e7-b719-d73e08c16ab6'::uuid, 'http://www.murphysboro.com/'),
  ('1801978e-2497-4be6-8838-bb62221a044d'::uuid, 'http://www.nashuanh.gov'),
  ('8396cf4b-332e-4f31-b0f1-7c5e47093b4b'::uuid, 'https://www.paris.fr/'),
  ('3dc1649e-ffff-4321-ba92-aea6201ab902'::uuid, 'https://prefeitura.poa.br/'),
  ('a81f8a0a-e6e4-4c8c-9c96-a3d420bab116'::uuid, 'http://www.sjc.sp.gov.br/'),
  ('4682787c-4017-4d0e-bfd9-13fef495f898'::uuid, 'http://www.cob.us/')
)
update public.cities c
   set official_website = null,
       needs_attention = c.needs_attention or c.wikidata_qid is not null,
       enrichment_status = coalesce(c.enrichment_status, '{}'::jsonb)
         || jsonb_build_object('official_website_removed', jsonb_build_object(
              'value', w.url, 'reason', 'official website of a different city', 'at', now()))
  from wrong w
 where c.id = w.id and c.official_website = w.url;

do $verify$
begin
  if exists (select 1 from public.cities where official_website in (
      'https://www.newarknj.gov/', 'https://www.paris.fr/', 'https://www.koszalin.pl/', 'https://www.lohne.de/', 'https://sf.gov/')
     and slug in ('brick-us-2ls1s', 'par-gb-n8jw1', 'kos-gr-9jvjc', 'loehne', 'frisco-us-xyxtu')) then
    raise exception 'P1 failed: a city still carries another city''s official website';
  end if;
  if not exists (select 1 from public.cities where slug = 'paris' and official_website = 'https://www.paris.fr/') then
    raise exception 'P2 failed: Paris lost its own official website';
  end if;
end $verify$;
