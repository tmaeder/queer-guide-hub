-- Two agenda feeds found no events. Neither was a parser bug in the model
-- step; both fed it the wrong text.
--
-- queerconnect-kc: the calendar on queerconnect.org/queercalendar is a
--   SociableKit "Facebook page events" widget inside a Wix HTML embed. The
--   events never reach the host page, so the model saw only the page's blurb
--   (2,643 tokens, 0 events). The widget's data is a public JSON feed
--   (data.accentapi.com/feed/177210.json, ~56 occurrences with UTC times and
--   coordinates). The feed moves to the new `sociablekit` adapter.
--
-- gayagenda-ch: the extract worker's main-content pass dropped the agenda
--   list (the model got ~500 tokens, system prompt included). The server HTML
--   holds the list, so `plain` reads it directly.
--
-- Both stored page hashes are cleared so the next run extracts again.

alter table public.event_agenda_feeds drop constraint if exists event_agenda_feeds_adapter_check;
alter table public.event_agenda_feeds add constraint event_agenda_feeds_adapter_check
  check (adapter in ('tribe','squarespace','ics','jsonld_itemlist','llm_page','sociablekit'));

update public.event_agenda_feeds
   set adapter = 'sociablekit',
       url = 'https://data.accentapi.com/feed/177210.json',
       config = (config - 'render' - 'max_chunks'),
       last_content_hash = null,
       notes = 'SociableKit Facebook-events widget embedded on https://www.queerconnect.org/queercalendar (widget 177210); read its JSON feed.'
 where slug = 'queerconnect-kc';

update public.event_agenda_feeds
   set config = config || '{"plain": true}'::jsonb,
       last_content_hash = null
 where slug = 'gayagenda-ch';

do $verify$
begin
  if exists (select 1 from public.event_agenda_feeds where slug = 'queerconnect-kc')
     and not exists (select 1 from public.event_agenda_feeds
                     where slug = 'queerconnect-kc' and adapter = 'sociablekit'
                       and url = 'https://data.accentapi.com/feed/177210.json') then
    raise exception 'P1 failed: queerconnect-kc is not on the sociablekit feed';
  end if;
  if exists (select 1 from public.event_agenda_feeds where slug = 'gayagenda-ch')
     and not exists (select 1 from public.event_agenda_feeds
                     where slug = 'gayagenda-ch' and coalesce((config->>'plain')::boolean, false)) then
    raise exception 'P2 failed: gayagenda-ch does not read plain HTML';
  end if;
end
$verify$;
