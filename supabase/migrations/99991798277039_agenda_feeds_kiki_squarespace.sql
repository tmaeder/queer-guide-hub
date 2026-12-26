-- Kiki (kiki.events), Zürich gay party label, from the 2026-12-25 review of
-- queer event agendas. Its site is Squarespace, whose ?format=json carries
-- every party with venue and address, so the feed moves from the LLM page
-- reader to the squarespace adapter. The 30 past parties back to 2023 were
-- imported once with a config_override include_past run.

update public.event_agenda_feeds
   set adapter = 'squarespace',
       notes = 'Squarespace events collection (?format=json): upcoming parties with venue and address.',
       last_content_hash = null
 where slug = 'kiki-events' and adapter = 'llm_page';
