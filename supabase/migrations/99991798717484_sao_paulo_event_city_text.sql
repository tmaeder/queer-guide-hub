-- Two São Paulo events carried the city text "Sao Paulo" while the other 260
-- say "São Paulo"; all 262 already link to the same city row (Q174), so this
-- is a spelling fix on events.city, not a city merge. Highlights showed both
-- spellings side by side.
update public.events e
set city = c.name
from public.cities c
where c.id = e.city_id
  and c.wikidata_qid = 'Q174'
  and e.duplicate_of_id is null
  and e.city = 'Sao Paulo';

do $verify$
begin
  if exists (
    select 1 from public.events e join public.cities c on c.id = e.city_id
    where c.wikidata_qid = 'Q174' and e.duplicate_of_id is null and e.city = 'Sao Paulo'
  ) then
    raise exception 'São Paulo events still spelled "Sao Paulo"';
  end if;
end
$verify$;
