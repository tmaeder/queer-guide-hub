-- Soho Dublin: new venue from its Google Maps listing.
--
-- Source: three screenshots of the Google Maps listing sent by the site owner
-- on 2026-12-19 (overview, opening hours, "Info" block).
--
-- Checked absent before writing: no venue slug like 'soho%' in Dublin, no
-- organization named like it, no venue with its phone number, and nothing at
-- its address among the live venues around Capel Street.
--
-- Location: "144 Capel St, North City, Dublin, D01 PF65"; coordinates are
-- decoded from the listing's plus code 8PXJ+2H (Dublin), i.e. 9C5M8PXJ+2H
-- -> 53.347563, -6.268563. The same decoding of Outhouse's 8PXJ+W6 gives the
-- coordinates already stored for Outhouse, which is the check on the method.
--
-- Category 'shop' with tag 'queer-friendly' follows the other adult shops in
-- the corpus (Prowler, Fetish Daddy). The listing's window carries a progress
-- pride flag. Its website is a bare "facebook.com" with no page path, so no
-- website is stored rather than a guessed URL.

insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                           latitude, longitude, phone, description, tags, hours, data_source)
select 'Soho Dublin', 'soho-dublin', 'shop', '144 Capel St, North City, Dublin', 'D01 PF65',
       'Dublin', c.id, 'IE', c.country_id,
       53.347563, -6.268563, '+353894111369',
       'Adult shop on Capel Street in Dublin 1 selling sex toys, lingerie and poppers.',
       array['queer-friendly'],
       jsonb_build_object(
         'source', 'google_maps',
         'display', 'Mon-Sat 09:00-23:55, Sun 10:00-23:55',
         'regular', jsonb_build_array(
           jsonb_build_object('day', 1, 'open', '0900', 'close', '2355'),
           jsonb_build_object('day', 2, 'open', '0900', 'close', '2355'),
           jsonb_build_object('day', 3, 'open', '0900', 'close', '2355'),
           jsonb_build_object('day', 4, 'open', '0900', 'close', '2355'),
           jsonb_build_object('day', 5, 'open', '0900', 'close', '2355'),
           jsonb_build_object('day', 6, 'open', '0900', 'close', '2355'),
           jsonb_build_object('day', 7, 'open', '1000', 'close', '2355')
         ),
         'observed_at', '2026-12-19T12:16:00Z'),
       'manual'
  from public.cities c
 where c.id = '11eb1638-dc2a-4089-a3ee-4997b97c4633'  -- Dublin, IE (Outhouse's city)
   and not exists (select 1 from public.venues v
                    where v.slug = 'soho-dublin'
                       or (v.city_id = c.id and v.address ilike '144 Capel St%'));

do $verify$
begin
  -- Soft where the city is absent (a partial database), hard otherwise.
  if exists (select 1 from public.cities where id = '11eb1638-dc2a-4089-a3ee-4997b97c4633')
     and not exists (select 1 from public.venues
                      where city_id = '11eb1638-dc2a-4089-a3ee-4997b97c4633'
                        and (slug = 'soho-dublin' or address ilike '144 Capel St%')) then
    raise exception 'soho dublin: venue not present after insert';
  end if;
end
$verify$;
