-- Two read-only sentinels for scripts/check-pipeline-health.mjs.
--
-- 1. replication_slot_signals(): retained WAL and state of every replication
--    slot. Two logical slots exist today, both Supabase Realtime (wal2json and
--    pgoutput). wal_level = logical and max_slot_wal_keep_size = 3072 MB, so a
--    stalled consumer can hold up to 3 GB of WAL on a disk-constrained database
--    before Postgres invalidates the slot. Nothing watched this before.
--    (docs/audits/2026-12-db-load-sync/EVALUATION.md, section B.)
--
-- 2. search_trigger_scope_signals(): for every value-scoped search trigger,
--    the columns the LIVE search_documents_index_* body reads that the
--    trigger's WHEN clause does not compare. A missing column means a change
--    to it never reaches search. The migrations that scoped these triggers
--    assert this once, at apply time; a later CREATE OR REPLACE of an indexer
--    that reads a new column would pass every one of those checks and go
--    stale silently. This re-checks it nightly against what the database runs.
--
-- Both report probe_ok and the number of things they looked at separately
-- from the counts, because an empty result and a clean one would otherwise
-- read the same. SECURITY DEFINER, service_role only: pg_replication_slots and
-- the function bodies are not for anon or members.

create or replace function public.replication_slot_signals()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_slots jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'slot_name',      s.slot_name,
           'plugin',         s.plugin,
           'slot_type',      s.slot_type,
           'active',         s.active,
           'wal_status',     s.wal_status,
           'retained_bytes', pg_catalog.pg_wal_lsn_diff(pg_catalog.pg_current_wal_lsn(), s.restart_lsn)::bigint,
           'safe_wal_size',  s.safe_wal_size
         ) order by s.slot_name), '[]'::jsonb)
    into v_slots
    from pg_catalog.pg_replication_slots s;

  return jsonb_build_object(
    'probe_ok', true,
    'slots_total', jsonb_array_length(v_slots),
    'max_slot_wal_keep_size_mb',
      (select setting::bigint from pg_catalog.pg_settings where name = 'max_slot_wal_keep_size'),
    'max_retained_bytes',
      coalesce((select max((e->>'retained_bytes')::bigint) from jsonb_array_elements(v_slots) e), 0),
    'inactive_slots',
      (select count(*) from jsonb_array_elements(v_slots) e where not (e->>'active')::boolean),
    'lost_slots',
      (select count(*) from jsonb_array_elements(v_slots) e where e->>'wal_status' in ('lost', 'unreserved')),
    'slots', v_slots
  );
end
$fn$;

create or replace function public.search_trigger_scope_signals()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  r         record;
  v_def     text;
  v_when    text;
  v_missing text[];
  v_refs    int;
  v_out     jsonb := '[]'::jsonb;
  v_checked int := 0;
  v_gaps    int := 0;
begin
  for r in
    select * from (values
      ('organizations',        'trg_search_documents_organization_upd', 'search_documents_index_organizations', 'o'),
      ('events',               'trg_search_documents_event_upd',        'search_documents_index_events',        'e'),
      ('marketplace_listings', 'trg_search_documents_marketplace_upd',  'search_documents_index_marketplace',   'm'),
      ('news_articles',        'trg_search_documents_news_upd',         'search_documents_index_news',          'n'),
      ('venues',               'trg_search_documents_venue_upd',        'search_documents_index_venues',        'v'),
      ('personalities',        'trg_search_documents_personality_upd',  'search_documents_index_personalities', 'p')
    ) as t(tbl, trg, fn, alias)
  loop
    select pg_catalog.pg_get_triggerdef(t.oid) into v_when
      from pg_catalog.pg_trigger t
     where t.tgrelid = pg_catalog.to_regclass('public.' || r.tbl)
       and t.tgname = r.trg
       and t.tgenabled <> 'D';

    select pg_catalog.pg_get_functiondef(p.oid) into v_def
      from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;

    if v_when is null or v_def is null then
      v_out := v_out || jsonb_build_object('table', r.tbl, 'trigger_present', v_when is not null,
                                           'indexer_present', v_def is not null);
      v_gaps := v_gaps + 1;
      continue;
    end if;

    select count(distinct m[1]),
           coalesce(array_agg(distinct substring(m[1] from length(r.alias) + 2))
             filter (where substring(m[1] from length(r.alias) + 2) <> 'id'
                       and v_when !~ ('\mnew\.' || substring(m[1] from length(r.alias) + 2) || '\M')),
             '{}')
      into v_refs, v_missing
      from regexp_matches(v_def, '\m' || r.alias || '\.[a-z_][a-z0-9_]*', 'g') m;

    v_checked := v_checked + 1;
    if cardinality(v_missing) > 0 then
      v_gaps := v_gaps + 1;
    end if;
    v_out := v_out || jsonb_build_object(
      'table', r.tbl, 'trigger_present', true, 'indexer_present', true,
      'columns_read', v_refs, 'missing', to_jsonb(v_missing));
  end loop;

  return jsonb_build_object(
    'probe_ok', true,
    'triggers_checked', v_checked,
    'tables_with_gaps', v_gaps,
    'tables', v_out
  );
end
$fn$;

revoke all on function public.replication_slot_signals()     from public, anon, authenticated;
revoke all on function public.search_trigger_scope_signals() from public, anon, authenticated;
grant execute on function public.replication_slot_signals()     to service_role;
grant execute on function public.search_trigger_scope_signals() to service_role;

do $verify$
declare
  v jsonb;
begin
  v := public.replication_slot_signals();
  if (v->>'probe_ok')::boolean is not true then
    raise exception 'P1 failed: replication_slot_signals() did not return probe_ok';
  end if;

  v := public.search_trigger_scope_signals();
  if (v->>'triggers_checked')::int < 1 then
    raise exception 'P2 failed: search_trigger_scope_signals() checked no trigger';
  end if;

  if has_function_privilege('anon', 'public.replication_slot_signals()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.replication_slot_signals()', 'EXECUTE')
     or has_function_privilege('anon', 'public.search_trigger_scope_signals()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.search_trigger_scope_signals()', 'EXECUTE') then
    raise exception 'P3 failed: a signals function is executable by anon or authenticated';
  end if;
end
$verify$;
