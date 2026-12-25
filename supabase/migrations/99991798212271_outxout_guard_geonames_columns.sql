-- The Out x Out venue linker raised on every municipality link, and that froze
-- the whole automatic review resolution for two days.
--
-- 99991797885054 (2026-12-21) added zzzzzzzzzzzz_content_geonames_place, a
-- BEFORE trigger that fills events.city_raw and events.city_place_id whenever
-- city or city_id changes. reconcile_outxout_event_venues moves an event to the
-- venue's municipality (city, city_id) and then checks that nothing else on the
-- row changed. Its exclusion list predates the two derived columns, so the check
-- raised "Publisher reference changed unrelated event fields" on event
-- 05064477 (Keisha D, Palm Springs -> Cathedral City) from 2026-12-23 12:27.
-- Three hourly failures auto-paused review_automatic_resolution, and ~28
-- reconcilers that exit 'paused' while it is disabled stopped with it, among
-- them retire_tag_proposal_groups and reconcile_unmapped_import_tags. Their own
-- crons kept reporting success. Measured on 2026-12-25: 341 open entity-tag
-- proposals already classified (lgbtq 93 generic_label; restroom 79, unisex 62,
-- discreet 17, changing-table 15 unmapped) were waiting only on this.
--
-- Fix: exclude the two derived columns from the check. They follow city/city_id,
-- which the check already verifies against the venue. The non-municipality
-- branch never sets city/city_id, so the trigger does not fire there.
-- Then re-arm the automation: enabled and failure count reset together, cron
-- re-created from the registry command (the nightly sync unscheduled it).
set local lock_timeout = '5s';

do $patch$
declare
  d text;
  old_a text := $a$array['venue_id','latitude','longitude','city_id','city','state','updated_at','field_provenance','geo_linked_at','safety_gated']$a$;
  new_a text := $a$array['venue_id','latitude','longitude','city_id','city','state','city_raw','city_place_id','updated_at','field_provenance','geo_linked_at','safety_gated']$a$;
begin
  d := regexp_replace(pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position(new_a in d) > 0 then
    raise notice 'reconcile_outxout_event_venues already excludes city_raw/city_place_id; skipping';
    return;
  end if;
  if (length(d) - length(replace(d, old_a, ''))) / length(old_a) <> 2 then
    raise exception 'reconcile_outxout_event_venues guard contract changed';
  end if;
  execute replace(d, old_a, new_a);
end
$patch$;

do $rearm$
begin
  if not exists (select 1 from public.admin_automations where slug = 'review_automatic_resolution') then
    raise notice 'review_automatic_resolution has no registry row here (schema-only snapshot); skipping';
    return;
  end if;
  update public.admin_automations
     set enabled = true, lifecycle_state = 'active', consecutive_failures = 0, updated_at = now()
   where slug = 'review_automatic_resolution' and lifecycle_state = 'auto_paused';
  perform cron.schedule(action->>'jobname', schedule, public.admin_automation_effective_command(slug, action->>'command'))
     from public.admin_automations
    where slug = 'review_automatic_resolution' and enabled and lifecycle_state = 'active';
end
$rearm$;

do $verify$
declare d text;
begin
  d := regexp_replace(pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if (length(d) - length(replace(d, '''city_raw'',''city_place_id''', ''))) / length('''city_raw'',''city_place_id''') <> 2 then
    raise exception 'P1 failed: both guard arrays must exclude city_raw and city_place_id';
  end if;
  if exists (select 1 from public.admin_automations where slug = 'review_automatic_resolution' and enabled)
     and not exists (select 1 from cron.job where jobname = 'review_automatic_resolution' and active) then
    raise exception 'P2 failed: review_automatic_resolution enabled but not scheduled';
  end if;
end
$verify$;
