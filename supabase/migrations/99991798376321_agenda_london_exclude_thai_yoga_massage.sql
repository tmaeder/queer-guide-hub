-- london-lgbtq-centre: besides the "E.H Counselling" appointments (excluded in
-- 99991798288152), 11 of its entries are "Thai Yoga Massage", bookable
-- individual treatments, not public events. They are excluded from now on, and
-- the 11 already published (no other source) are deleted.

begin;

update public.event_agenda_feeds
   set config = config || '{"exclude_title_pattern":"counsel+ing|thai\\s*yoga\\s*massage"}'::jsonb
 where slug = 'london-lgbtq-centre';

delete from public.events e
 where e.title ~* 'thai\s*yoga\s*massage'
   and exists (select 1 from public.event_sources s
                where s.event_id = e.id and s.source_slug = 'agenda-london-lgbtq-centre')
   and not exists (select 1 from public.event_sources s
                    where s.event_id = e.id and s.source_slug <> 'agenda-london-lgbtq-centre');

update public.ingestion_staging
   set review_status = 'rejected'
 where target_table = 'events'
   and source_name = 'agenda-london-lgbtq-centre'
   and raw_data::text ~* 'thai\s*yoga\s*massage'
   and review_status in ('auto', 'pending', 'pending_review');

-- Postconditions count bad rows only: CI replays this file on a snapshot that
-- may predate the feed, where there is nothing to check.
do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from public.event_agenda_feeds
   where slug = 'london-lgbtq-centre'
     and config->>'exclude_title_pattern' is distinct from 'counsel+ing|thai\s*yoga\s*massage';
  if v_n <> 0 then raise exception 'london-lgbtq-centre has no Thai yoga massage filter'; end if;

  select count(*) into v_n from public.events e
   where e.title ~* 'thai\s*yoga\s*massage'
     and exists (select 1 from public.event_sources s
                  where s.event_id = e.id and s.source_slug = 'agenda-london-lgbtq-centre')
     and not exists (select 1 from public.event_sources s
                      where s.event_id = e.id and s.source_slug <> 'agenda-london-lgbtq-centre');
  if v_n <> 0 then raise exception '% Thai yoga massage appointments are still published', v_n; end if;
end $verify$;

commit;
