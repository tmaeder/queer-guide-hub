-- PinkUk's future prides (pinkuk.com), from the 2026-12-25 review of queer
-- event agendas: ~400 prides and LGBTQ+ festivals worldwide, published inline
-- on one page as a JSON-LD @graph of Events with addresses. Times carry no
-- offset and are mostly placeholders (12:00), and a worldwide list has no
-- single zone, so dates only. Event URLs are published as
-- "/events//events/<path>"; the reader collapses that.
-- robots.txt blocks AI-training crawlers only; /events/ is open to others.

insert into public.event_agenda_feeds (slug, name, url, adapter, config, enabled, notes) values
  ('pinkuk-future-prides', 'PinkUk future prides', 'https://pinkuk.com/events/future-prides.aspx', 'jsonld_itemlist',
   '{"date_only":true}', true,
   'Worldwide prides and festivals inline as JSON-LD Events; dates only.')
on conflict (slug) do nothing;
