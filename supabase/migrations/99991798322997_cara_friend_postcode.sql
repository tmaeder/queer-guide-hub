-- Cara-Friend, Belfast: postcode BT1 2DZ corrected to BT1 2DX on the venue and
-- on its organization rows. cara-friend.org.uk/contact-us gives 23-31 Waring
-- Street, BT1 2DX; The Rainbow Project in the same building was corrected in
-- 99991798290195.
--
-- Phone, email and website were empty on the venue; the same contact page gives
-- (028) 9089 0202 and admin@cara-friend.org.uk. The organization gets the phone
-- and email where empty, and its website moves from the old GLYNI project page
-- to the home page. Every write is guarded, so a re-run changes nothing.

do $mig$
begin
  perform set_config('app.actor', 'migration:99991798322997_cara_friend_postcode', true);

  update public.venues set postal_code = 'BT1 2DX'
   where id = 'd3daebd0-f159-471b-80e1-621862c62e53' and postal_code = 'BT1 2DZ';

  update public.organizations set postal_code = 'BT1 2DX'
   where id in ('d9ccc0d3-9b73-40e5-be70-ac9c4ac90f07', '8a87df7a-57f6-4116-9c29-557da96de45b')
     and postal_code = 'BT1 2DZ';

  update public.venues
     set phone   = coalesce(nullif(btrim(phone), ''), '+442890890202'),
         email   = coalesce(nullif(btrim(email), ''), 'admin@cara-friend.org.uk'),
         website = coalesce(nullif(btrim(website), ''), 'https://cara-friend.org.uk/')
   where id = 'd3daebd0-f159-471b-80e1-621862c62e53'
     and (nullif(btrim(phone), '') is null or nullif(btrim(email), '') is null or nullif(btrim(website), '') is null);

  update public.organizations
     set phone   = coalesce(nullif(btrim(phone), ''), '+442890890202'),
         email   = coalesce(nullif(btrim(email), ''), 'admin@cara-friend.org.uk'),
         website = case when website = 'http://www.cara-friend.org.uk/projects/glyni'
                        then 'https://cara-friend.org.uk/' else website end
   where id = 'd9ccc0d3-9b73-40e5-be70-ac9c4ac90f07'
     and (nullif(btrim(phone), '') is null or nullif(btrim(email), '') is null
          or website = 'http://www.cara-friend.org.uk/projects/glyni');
end
$mig$;

do $verify$
begin
  if exists (select 1 from public.venues
              where id = 'd3daebd0-f159-471b-80e1-621862c62e53' and postal_code = 'BT1 2DZ')
     or exists (select 1 from public.organizations
                 where id in ('d9ccc0d3-9b73-40e5-be70-ac9c4ac90f07', '8a87df7a-57f6-4116-9c29-557da96de45b')
                   and postal_code = 'BT1 2DZ') then
    raise exception 'cara-friend: postcode BT1 2DZ still stored';
  end if;
  if exists (select 1 from public.venues
              where id = 'd3daebd0-f159-471b-80e1-621862c62e53'
                and (nullif(btrim(phone), '') is null or nullif(btrim(email), '') is null
                     or nullif(btrim(website), '') is null)) then
    raise exception 'cara-friend: venue still lacks phone, email or website';
  end if;
end
$verify$;
