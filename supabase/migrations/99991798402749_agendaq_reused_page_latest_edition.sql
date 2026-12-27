-- AgendaQ reuses one page for several yearly editions and reports "first date
-- to last date" as the period. Our one-off import of October 2026 stored that
-- period, so two New Year parties became one event lasting a year.
--
-- Only rows where raw.dates settles the question are changed:
--   * at least two one-off dates, none a recurring rule or cancellation;
--   * every date lasts at most three days and lies at least 270 days after the
--     previous one (series with closer dates stay as they are);
--   * the page was last updated after the previous edition had ended, so its
--     text, image and ticket link describe the latest edition;
--   * the event still carries exactly the imported end.
-- The event becomes that latest edition. Earlier dates are kept in
-- field_provenance.earlier_editions, not published as events: the page gives
-- their dates, but no longer their place, programme or price.
-- An event that turns out to be a copy of an existing one is refused by
-- guard_content_insert and stays as it is, for the duplicate review.
-- A ticket link that names an earlier year only is removed.

do $$
declare
  n record;
  changed uuid[] := '{}';
begin
  perform set_config('app.actor', 'migration:agendaq_reused_page_latest_edition', true);
  create temp table edition on commit drop as
  with candidate as (
    select e.id, e.start_date, e.end_date, e.ticket_url, s.source_url, s.raw
    from public.events e
    join lateral (
      select es.source_url, es.payload->'raw' as raw from public.event_sources es
      where es.event_id = e.id and es.source_slug = 'agendaq'
        and jsonb_typeof(es.payload#>'{raw,dates}') = 'array'
      order by es.is_primary desc, es.last_seen_at desc limit 1) s on true
    where e.data_source = 'agendaq' and e.duplicate_of_id is null and e.schedule is null
      and e.end_date - e.start_date > interval '30 days'
      and not exists (select 1 from jsonb_array_elements(s.raw->'dates') d
        where coalesce(d->1->>'recurring', '') <> '' or upper(coalesce(d->1->>'label', '')) = 'CANCEL'
          or coalesce(d->1->>'tz', '') = ''
          or coalesce(d->1->>'start', '') !~ '^\d{4}-\d\d-\d\d$' or coalesce(d->1->>'end', '') !~ '^\d{4}-\d\d-\d\d$'
          or coalesce(d->1->>'startH', '') !~ '^\d\d:\d\d$' or coalesce(d->1->>'endH', '') !~ '^\d\d:\d\d$')
  ), dated as (
    select c.id, d.day, d.last_day,
      (d.day + d.opens) at time zone d.tz as starts,
      ((case when d.last_day = d.day and d.closes <= d.opens then d.day + 1 else d.last_day end) + d.closes)
        at time zone d.tz as ends
    from candidate c
    cross join lateral (
      select x->1->>'tz' as tz, (x->1->>'start')::date as day, (x->1->>'end')::date as last_day,
        (x->1->>'startH')::time as opens, (x->1->>'endH')::time as closes
      from jsonb_array_elements(c.raw->'dates') x) d
  ), ordered as (
    select *, row_number() over w as position, day - lead(day) over w as days_since_previous
    from dated window w as (partition by id order by day desc)
  ), summary as (
    select id, max(starts) filter (where position = 1) as starts, max(ends) filter (where position = 1) as ends,
      max(last_day) filter (where position = 2) as previous_day,
      jsonb_agg(jsonb_build_object('start', starts, 'end', ends) order by day) filter (where position > 1) as earlier
    from ordered group by id
    having count(*) > 1 and max(last_day - day) <= 3 and bool_and(ends > starts)
      and min(days_since_previous) >= 270
  )
  select c.id, s.starts, s.ends, s.earlier, c.source_url, c.start_date as old_start, c.end_date as old_end,
    c.ticket_url as old_ticket,
    -- The year in the address, without its fragment, is older than this edition.
    coalesce((select max(m[1]::int) from regexp_matches(split_part(c.ticket_url, '#', 1), '(?<!\d)(20[12]\d)(?!\d)', 'g') m)
      < extract(year from s.starts), false) as ticket_is_older
  from candidate c join summary s on s.id = c.id
  where s.ends = c.end_date and (c.raw->>'updatedOn')::timestamptz::date > s.previous_day;

  for n in select * from edition order by id loop
    begin
      update public.events e set
        start_date = n.starts,
        end_date = n.ends,
        ticket_url = case when n.ticket_is_older then null else e.ticket_url end,
        website = case when n.ticket_is_older and e.website = n.old_ticket then null else e.website end,
        field_provenance = coalesce(e.field_provenance, '{}'::jsonb) || jsonb_build_object(
          'start_date', coalesce(e.field_provenance->'start_date', '{}'::jsonb)
            || jsonb_build_object('source', 'agendaq:raw.dates', 'url', n.source_url, 'at', now()),
          'earlier_editions', n.earlier,
          'reused_page_correction', jsonb_strip_nulls(jsonb_build_object('at', now(),
            'before_start', n.old_start, 'before_end', n.old_end,
            'removed_ticket_url', case when n.ticket_is_older then n.old_ticket end)))
      where e.id = n.id;
      changed := changed || n.id;
    exception when unique_violation then
      raise notice 'not corrected, copy of an existing event: %', n.id;
    end;
  end loop;
  raise notice 'corrected % events to their latest edition', cardinality(changed);

  if exists (select 1 from public.events e where e.id = any (changed)
      and (e.end_date - e.start_date > interval '4 days' or e.end_date <= e.start_date)) then
    raise exception 'A corrected event still spans more than one edition';
  end if;
end
$$;
