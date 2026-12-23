-- voqueer: read VoQueer's events from Quouch, because voqueer.ch blocks robots.
--
-- The voqueer feed has never staged a row. voqueer.ch answers every automated
-- client with Cloudflare's "Sorry, you have been blocked" page (HTTP 403 on
-- /agenda/, /feed/, /?ical=1 and /wp-json/), and on 2026-12-23, with fresh
-- Firecrawl credits, Firecrawl's stealth engines were blocked too.
--
-- Quouch (quouch.com, a queer travel and community app) lists the same
-- programme on its VoQueer place page. That page answers plain HTTP and
-- embeds the programme in its own JSON-LD (a LocalBusiness whose `event` list
-- carries each event's start, end, title, location VoQueer/Lausanne/CH and
-- its own /lausanne/events/<slug>-<id> url). On 2026-12-23 it listed 7
-- upcoming events (Café Queer, the running, brunch, meditation and
-- international groups), but linked only 4 of them in its HTML, so the feed
-- reads the embedded list (new jsonld_links option `listing_events`) and
-- still follows the event links; the same event is kept once, keyed by its
-- own url.
--
-- The feed has staged nothing, so changing its URL and adapter changes no
-- source id that anything depends on. Events go through the normal pipeline
-- (validate, dedup, review gate, commit), so one VoQueer also lists on another
-- source is matched by event dedup, not added twice.

update public.event_agenda_feeds
set adapter = 'jsonld_links',
    url = 'https://www.quouch.com/lausanne/places/voqueer',
    config = (config - 'firecrawl' - 'max_chunks' - 'render' - 'plain')
             || '{"link_pattern": "^/lausanne/events/", "listing_events": true, "default_city": "Lausanne", "default_country": "CH", "timezone": "Europe/Zurich", "max_pages": 60}'::jsonb,
    last_content_hash = null,
    last_error = null,
    notes = 'voqueer.ch blocks every robot (Cloudflare 403, Firecrawl too). Read from the Quouch VoQueer place page, whose JSON-LD embeds the programme (listing_events), plus its linked /lausanne/events/ pages. jsonld_links.',
    updated_at = now()
where slug = 'voqueer';

do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from public.event_agenda_feeds
   where slug = 'voqueer'
     and adapter = 'jsonld_links'
     and url = 'https://www.quouch.com/lausanne/places/voqueer'
     and config->>'link_pattern' = '^/lausanne/events/'
     and (config->>'listing_events')::boolean
     and not (config ? 'firecrawl');
  if v_n <> 1 then
    raise exception 'voqueer feed is not reading the Quouch place page with jsonld_links';
  end if;
end $verify$;
