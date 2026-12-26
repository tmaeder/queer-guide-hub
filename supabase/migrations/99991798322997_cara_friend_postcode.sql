-- Cara-Friend, Belfast: postcode BT1 2DZ corrected to BT1 2DX on the venue and
-- on its organization rows. cara-friend.org.uk/contact-us gives 23-31 Waring
-- Street, BT1 2DX; The Rainbow Project in the same building was corrected in
-- 99991798290195. Guarded on the wrong value, so a re-run changes nothing.

do $mig$
begin
  perform set_config('app.actor', 'migration:99991798322997_cara_friend_postcode', true);

  update public.venues set postal_code = 'BT1 2DX'
   where id = 'd3daebd0-f159-471b-80e1-621862c62e53' and postal_code = 'BT1 2DZ';

  update public.organizations set postal_code = 'BT1 2DX'
   where id in ('d9ccc0d3-9b73-40e5-be70-ac9c4ac90f07', '8a87df7a-57f6-4116-9c29-557da96de45b')
     and postal_code = 'BT1 2DZ';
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
end
$verify$;
