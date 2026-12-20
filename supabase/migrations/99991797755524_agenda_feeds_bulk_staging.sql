-- ============================================================================
-- Agenda feeds: stage rows through one RPC that defers the ingestion wake-up.
--
-- Measured on prod 2026-12-20: inserting ONE row into ingestion_staging over
-- REST costs ~4.2 s, because enqueue_ingestion_domain() calls
-- dispatch_ingestion_domain_queue() for every row (~2.5 s each). A 5-row
-- insert hits the 8 s statement timeout, which is why 360.ch, both Queer
-- Social Club calendars, justboys and queerofficers stage nothing.
--
-- 20261218165204 added the escape hatch: with the transaction-local
-- app.ingestion_defer_dispatch = 'on' the trigger still writes its queue row
-- and only the wake-up is skipped. A REST insert cannot set it, so this RPC
-- does: it sets the flag, inserts and updates the rows, then dispatches once.
-- Measured: 50 rows insert in 2.5 s with the flag on, plus 2.5 s for the one
-- dispatch.
--
-- Also: the three llm_page feeds that returned 0 events on their first run
-- (qmeet.nl, gayagenda.ch, queerconnect.org) stored a page hash, which marks
-- the page as already read. The hash is cleared so they are read again, and
-- qmeet.nl is switched to Browser Rendering (its list is client-rendered).
-- ============================================================================

create or replace function public.agenda_stage_rows(p_inserts jsonb, p_updates jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_inserted int := 0;
  v_updated int := 0;
begin
  if current_user not in ('postgres', 'service_role')
     and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') <> 'service_role' then
    raise exception 'Service actor required' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_inserts, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_updates, '[]'::jsonb)) <> 'array' then
    raise exception 'p_inserts and p_updates must be arrays' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_inserts, '[]'::jsonb)) + jsonb_array_length(coalesce(p_updates, '[]'::jsonb)) > 100 then
    raise exception 'at most 100 rows per call' using errcode = '22023';
  end if;

  perform set_config('app.ingestion_defer_dispatch', 'on', true);

  -- Only agenda feeds use this function; refuse anything else so it cannot
  -- become a general staging back door.
  insert into public.ingestion_staging (source_type, source_name, source_entity_id, entity_type, target_table, raw_data, normalized_data, job_id)
  select r->>'source_name', r->>'source_name', r->>'source_entity_id', r->>'entity_type', r->>'target_table',
         coalesce(r->'raw_data', '{}'::jsonb), r->'normalized_data', '00000000-0000-0000-0000-000000000000'::uuid
    from jsonb_array_elements(coalesce(p_inserts, '[]'::jsonb)) r
   where r->>'source_name' like 'agenda-%'
     and r->>'target_table' in ('events', 'venues')
     and r->>'entity_type' in ('event', 'venue')
     and coalesce(r->>'source_entity_id', '') <> ''
     and not exists (
       select 1 from public.ingestion_staging s
        where s.source_name = r->>'source_name' and s.source_entity_id = r->>'source_entity_id')
  on conflict do nothing;
  get diagnostics v_inserted = row_count;

  update public.ingestion_staging s
     set raw_data = coalesce(u->'raw_data', s.raw_data),
         normalized_data = u->'normalized_data',
         updated_at = now(),
         disposition = case when s.disposition = 'committed' then 'pending' else s.disposition end,
         processed_at = case when s.disposition = 'committed' then null else s.processed_at end,
         error_message = case when s.disposition = 'committed' then null else s.error_message end
    from jsonb_array_elements(coalesce(p_updates, '[]'::jsonb)) u
   where s.id = (u->>'id')::uuid
     and s.source_name like 'agenda-%'
     and u ? 'normalized_data';
  get diagnostics v_updated = row_count;

  if v_inserted + v_updated > 0 then
    begin
      perform public.dispatch_ingestion_domain_queue();
    exception when others then
      raise log 'agenda_stage_rows: ingestion wakeup deferred: %', sqlstate;
    end;
  end if;

  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated);
end
$fn$;

revoke all on function public.agenda_stage_rows(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.agenda_stage_rows(jsonb, jsonb) to service_role;

update public.event_agenda_feeds
   set config = config || '{"render":true}'::jsonb, updated_at = now()
 where slug = 'qmeet-nl';

update public.event_agenda_feeds
   set last_content_hash = null, updated_at = now()
 where adapter = 'llm_page' and coalesce(last_event_count, 0) = 0;

do $verify$
begin
  if not exists (select 1 from pg_proc where oid = 'public.agenda_stage_rows(jsonb,jsonb)'::regprocedure and prosecdef) then
    raise exception 'P1 failed: agenda_stage_rows missing or not security definer';
  end if;
  if has_function_privilege('anon', 'public.agenda_stage_rows(jsonb,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.agenda_stage_rows(jsonb,jsonb)', 'execute') then
    raise exception 'P2 failed: agenda_stage_rows is callable by anon or authenticated';
  end if;
end
$verify$;
