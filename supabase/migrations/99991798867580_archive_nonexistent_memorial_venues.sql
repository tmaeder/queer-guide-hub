-- Three "venues" describe memorials that research found do not exist at the
-- stored place (no source confirms them): the Lohana Berkins monument
-- (stored in a Spanish village), the "LGBT Monument" in Santo Domingo and
-- the "Puerta del Sol LGTBI+ Memorial" in Madrid. Archived through
-- decide_venue_nonvenue, which records the prior state; nothing is deleted.
do $arch$
declare r record; v_res jsonb;
begin
  perform set_config('app.actor', 'migration:archive_nonexistent_memorial_venues', true);
  for r in select v.id, v.slug from public.venues v
    where v.slug in ('lohana-berkins-monument', 'lgbt-monument-1', 'puerta-del-sol-lgtbi-memorial')
      and v.duplicate_of_id is null and coalesce(v.review_status, '') <> 'archived'
  loop
    v_res := public.decide_venue_nonvenue(r.id, true,
      'Memorial not confirmed to exist at this place (landmark research 2027-01-01)', true);
    if v_res->>'ok' is distinct from 'true' then
      raise exception 'archive of % failed: %', r.slug, v_res;
    end if;
  end loop;
end $arch$;
