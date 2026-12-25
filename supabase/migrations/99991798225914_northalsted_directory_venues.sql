-- Northalsted Business Alliance (northalsted.com), Chicago's Boystown.
--
-- VENUES. The site's business directory (WordPress post type
-- business-directory, 146 entries on 2026-12-25) was read in full. 33 already
-- exist as Chicago venues. Of the other 113, most are general neighbourhood
-- businesses (7-Eleven, Chase, Starbucks, Subway, IHOP, PetSmart, Verizon,
-- banks, dentists, real estate) and are not added. Added are the seven whose
-- own listing describes them as LGBTQ+-owned, LGBTQ+-focused or queer- and
-- trans-affirming:
--
--   Sway                 cannabis dispensary founded by LGBTQ+ rights activists.
--                        Northalsted lists it at "3656 N Halsted Street", a
--                        placeholder the directory gives to many unrelated
--                        businesses; the address here is from the dispensary's
--                        own site (everybodysway.com).
--   Strong Hands Gym     LGBTQ+-centric gym, self-defence and boxing.
--   Han Training         queer- and trans-affirming strength gym.
--   Equal Mental Health  therapy practice focused on the LGBTQ+ community.
--   Double Trip Press    LGBT-owned letterpress studio.
--   Late Night Medspa    LGBTQ- and veteran-owned medspa.
--   Fluid Fades          barber, "LGBTQ+ community welcomed and encouraged".
--
-- Not added: Avita Pharmacy (address is the 3656 placeholder and could not be
-- confirmed); Mistr (the listing says the clinic "opens in 2023", no current
-- address); The Brown Elephant and the Legacy Walk (already venues);
-- GRAB Magazine, Lakeside Pride Music Ensembles and CircuitEVENTS (organizations
-- without a place of their own). Coordinates are left to the geocoder; the
-- nightly village relink attaches them to Boystown (Northalsted).
--
-- EVENTS. The site has no structured event data (no iCal, no Events Calendar
-- API, no JSON-LD Event), so its listing page is an llm_page agenda feed.

insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                           phone, website, description, tags, data_source)
select x.name, x.slug, x.category, x.address, x.postal_code, c.name, c.id, 'US', c.country_id,
       x.phone, x.website, x.description, array['queer-friendly'], 'northalsted-directory'
  from (values
    ('Sway', 'sway-chicago', 'shop', '3340 N Halsted St', '60657', '+17736387929', 'https://www.everybodysway.com/',
     'Cannabis dispensary in Northalsted, founded by LGBTQ+ rights activists and a Black veteran working for cannabis social equity.'),
    ('Strong Hands Gym', 'strong-hands-gym', 'gym', '3924 N Broadway', '60613', '+17866471352', 'http://stronghandsgym.com',
     'LGBTQ+-centric gym with self-defence classes, boxing, personal and functional training. Founded by an openly gay boxer.'),
    ('Han Training', 'han-training', 'gym', '743 W Irving Park Rd', '60613', null, 'http://hantrainingchicago.com',
     'Queer- and trans-affirming strength gym. Trauma-informed, body-neutral coaching in very small groups; also hosts trans clothing swaps and self-defence workshops.'),
    ('Equal Mental Health', 'equal-mental-health', 'other', '3306 N Halsted St, Ste 1', '60657', '+13128251130', 'http://equalmentalhealth.com',
     'Therapy and mental health practice for adults, with a focus on the LGBTQ+ community.'),
    ('Double Trip Press', 'double-trip-press', 'shop', '3318 N Halsted St', '60657', '+17738572408', 'http://doubletrippress.com',
     'LGBT-owned letterpress and printing studio, printing one colour at a time on vintage presses. Wedding invitations for all couples.'),
    ('Late Night Medspa', 'late-night-medspa', 'salon', '3741 N Halsted St', '60613', '+18723462590', 'http://latenightmedspa.com/',
     'LGBTQ- and veteran-owned medspa with face and body aesthetic treatments. Open seven days a week with late hours.'),
    ('Fluid Fades', 'fluid-fades', 'salon', '3745 N Halsted St', '60613', '+18722165220', null,
     'Barber shop on Halsted. LGBTQ+ customers explicitly welcome.')
  ) as x(name, slug, category, address, postal_code, phone, website, description)
  join public.cities c on c.id = '5a45656d-9963-420a-b199-9184a222d01a'::uuid
 where not exists (select 1 from public.venues v
                    where v.duplicate_of_id is null
                      and (v.slug = x.slug
                           or (v.city_id = c.id and lower(v.name) = lower(x.name))));

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('northalsted', 'Northalsted Business Alliance', 'https://northalsted.com/upcoming/', 'llm_page',
   '{"plain":true,"timezone":"America/Chicago","max_chunks":3,"default_city":"Chicago","default_country":"US","hint":"Events of the Northalsted (Boystown) business district in Chicago: Pride Fest, Market Days, Halloween parade, holiday parties. Each entry has a date range; use the street or bar named on the entry as the venue, else Halsted Street. Skip past events."}',
   true, 'WordPress site with no structured event data; listing page read by the LLM adapter.')
on conflict (slug) do nothing;

do $verify$
declare v_missing int;
begin
  select count(*) into v_missing
    from (values ('Sway'),('Strong Hands Gym'),('Han Training'),('Equal Mental Health'),
                 ('Double Trip Press'),('Late Night Medspa'),('Fluid Fades')) t(name)
   where exists (select 1 from public.cities where id = '5a45656d-9963-420a-b199-9184a222d01a')
     and not exists (select 1 from public.venues v
                      where v.duplicate_of_id is null
                        and v.city_id = '5a45656d-9963-420a-b199-9184a222d01a'
                        and lower(v.name) = lower(t.name));
  if v_missing <> 0 then
    raise exception 'northalsted_directory_venues: % venues missing after insert', v_missing;
  end if;
  if not exists (select 1 from public.event_agenda_feeds where slug = 'northalsted') then
    raise exception 'northalsted_directory_venues: agenda feed missing';
  end if;
end $verify$;
