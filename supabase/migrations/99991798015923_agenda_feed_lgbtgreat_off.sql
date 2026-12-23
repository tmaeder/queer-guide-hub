-- lgbtgreat-events: switch the feed off; it lists no public events.
--
-- Since the Firecrawl credits renewed (2026-12-23) the feed reads the listing
-- again and finds 10 events, and the validator rejects all 10 with
-- E_NO_LOCATION. They are LGBT Great's corporate member events (NEXUS ERG
-- leader breakfasts, quarterly issue briefings, community exchanges). Their
-- pages say "Exclusive to LGBT Great member firms and invited guests", give
-- no venue, and half are virtual broadcasts; only one of ten names a place.
-- A default location would be invented (the Scotland and APAC events are not
-- in London), so the feed is disabled rather than given one. The row stays,
-- so it can be switched back on.

update public.event_agenda_feeds
set enabled = false,
    notes = 'Disabled 2026-12-23: members-only corporate events (LGBT Great member firms and invited guests), no venues, half virtual. Not public events.',
    updated_at = now()
where slug = 'lgbtgreat-events' and enabled;

do $verify$
begin
  if exists (select 1 from public.event_agenda_feeds where slug = 'lgbtgreat-events' and enabled) then
    raise exception 'lgbtgreat-events feed is still enabled';
  end if;
end $verify$;
