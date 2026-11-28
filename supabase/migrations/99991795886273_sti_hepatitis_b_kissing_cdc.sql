-- STI guide: hepatitis B x kissing cleared to match CDC.
--
-- Prior cell: risk 'low', blood_involved false, source NULL (Depistage.be).
-- CDC (https://www.cdc.gov/hepatitis-b/about/index.html, fetched 2026-11-28):
-- "Although HBV can be found in saliva, it is not spread through kissing or
-- sharing utensils".
-- The owner decided (2026-11-28)
-- that CDC wins here, so the cell becomes "no documented route".

delete from public.sti_transmission_risks r
 using public.unified_tags t
 where t.id = r.tag_id
   and t.slug = 'hepatitis-b'
   and r.practice_slug = 'kissing';

do $verify$
begin
  if exists (select 1 from public.sti_transmission_risks r
               join public.unified_tags t on t.id = r.tag_id
              where t.slug = 'hepatitis-b' and r.practice_slug = 'kissing') then
    raise exception 'hepatitis-b x kissing still rated';
  end if;
  -- Control: the rest of hepatitis B's routes survive.
  if not exists (select 1 from public.sti_transmission_risks r
                   join public.unified_tags t on t.id = r.tag_id
                  where t.slug = 'hepatitis-b') then
    raise exception 'hepatitis-b lost every route';
  end if;
end
$verify$;
