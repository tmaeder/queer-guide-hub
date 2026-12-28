-- pinkuk.com/events/ is a listing site, not an organizer's ticket page.
--
-- Measured 2026-12-28: 330 future events carry a pinkuk.com/events/... page as
-- ticket_url (306 also as website), all from the agenda-pinkuk-future-prides
-- feed, whose payload carries no organizer URL. The page already sits in
-- event_sources.source_url for every future one. Registering the host makes
-- sanitize_website_field drop it on the next write (kept at
-- enrichment_status.listing_url_removed); stored rows are cleaned in batches
-- after this lands, because run_listing_url_sweep is auto-paused on
-- statement timeouts. A real organizer link (Eventbrite, Nortic, the pride's
-- own site) is untouched: only this host and path match.
insert into public.listing_source_hosts (host, path_prefix, kind, reason) values
  ('pinkuk.com', '/events/', 'listing', 'scraped pride/event guide')
on conflict (host, path_prefix) do update set kind = excluded.kind, reason = excluded.reason;

do $verify$
begin
  if public.listing_source_kind('https://pinkuk.com/events/europe/germany/hamburg/x-2027') is distinct from 'listing' then
    raise exception 'P1 failed: a pinkuk event page is not a listing';
  end if;
  -- Only where the seed rows exist (a schema-only replay has none).
  if exists (select 1 from public.listing_source_hosts where host = 'eventbrite.com')
     and public.listing_source_kind('https://www.eventbrite.com/e/1') is distinct from 'ticketing' then
    raise exception 'P2 failed: eventbrite is no longer a ticketing page';
  end if;
  if public.listing_source_kind('https://www.nortic.se/ticket/event/1') is not null then
    raise exception 'P3 failed: an organizer ticket page is classed as a listing';
  end if;
end
$verify$;
