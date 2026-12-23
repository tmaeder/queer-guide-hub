-- run_event_tag_link: scan only events updated since the last complete run, unless the
-- tag vocabulary changed or the last full scan is over 6 hours old.
--
-- Every 10 minutes it unnested the tags of every tagged event (~57k) and anti-joined
-- ~269k event assignments to find missing (event, tag) pairs. Measured on prod: 39 s for
-- a run that found 0 pairs. A pair can only become missing when an event's tags change
-- (which bumps updated_at) or when a string becomes resolvable (a tag or approved alias
-- is added, renamed, merged or deprecated, which changes the tag map). So:
--   * the tag map's fingerprint is stored; a different fingerprint forces a full scan,
--     which keeps tag_hygiene_stats' "no resolvable pair older than an hour is missing"
--     invariant within one tick of a vocabulary change, as before;
--   * a full scan also runs if the last one is over 6 hours old (duplicates and anything
--     the window misses);
--   * otherwise only events with updated_at after the last complete run (minus 10 min)
--     are scanned. The window is the last run, not a fixed hour, because the cron does
--     not run 13:00-22:59 UTC.
-- A run whose work-list hit p_batch leaves the state alone, so the remainder is picked up
-- by the next run with the same (or wider) scope.

create table if not exists api_private.event_tag_link_state (
  id boolean primary key default true check (id),
  map_md5 text,
  full_at timestamptz,
  scanned_at timestamptz
);
revoke all on api_private.event_tag_link_state from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('api_private.run_event_tag_link(integer)'::regprocedure);
  v_a1 text := E'  v_tag_ids uuid[];\nbegin';
  v_b1 text := E'  v_tag_ids uuid[];\n'
    '  v_map_md5 text; v_prev_md5 text; v_prev_full timestamptz; v_prev_scanned timestamptz;\n'
    '  v_since timestamptz; v_rows int; v_started timestamptz := clock_timestamp();\n'
    'begin';
  v_a2 text := E'  create index on _map(key);\n  analyze _map;\n';
  v_b2 text := E'  create index on _map(key);\n  analyze _map;\n\n'
    '  -- Incremental unless the tag map changed or the last full scan is over 6 hours old.\n'
    '  select md5(string_agg(key || '':'' || tag_id::text, '','' order by key, tag_id)) into v_map_md5 from _map;\n'
    '  select s.map_md5, s.full_at, s.scanned_at into v_prev_md5, v_prev_full, v_prev_scanned\n'
    '    from api_private.event_tag_link_state s where s.id;\n'
    '  if v_prev_md5 is not distinct from v_map_md5 and v_prev_full > now() - interval ''6 hours''\n'
    '     and v_prev_scanned is not null then\n'
    '    v_since := v_prev_scanned - interval ''10 minutes'';\n'
    '  end if;\n';
  v_a3 text := E'         where coalesce(array_length(e.tags, 1), 0) > 0\n      ) w';
  v_b3 text := E'         where coalesce(array_length(e.tags, 1), 0) > 0\n'
    '           and (v_since is null or (e.updated_at > v_since and e.duplicate_of_id is null))\n'
    '      ) w';
  v_a4 text := E'  select count(distinct entity_id) into v_scanned from _todo;\n';
  v_b4 text := E'  select count(distinct entity_id), count(*) into v_scanned, v_rows from _todo;\n'
    '  if v_rows < greatest(p_batch, 0) then\n'
    '    insert into api_private.event_tag_link_state (id, map_md5, full_at, scanned_at)\n'
    '    values (true, v_map_md5, case when v_since is null then v_started else v_prev_full end, v_started)\n'
    '    on conflict (id) do update\n'
    '      set map_md5 = excluded.map_md5, full_at = excluded.full_at, scanned_at = excluded.scanned_at;\n'
    '  end if;\n';
begin
  if position('api_private.event_tag_link_state' in v_def) > 0 then
    return;  -- already applied
  end if;
  if (length(v_def) - length(replace(v_def, v_a1, ''))) / length(v_a1) <> 1
     or (length(v_def) - length(replace(v_def, v_a2, ''))) / length(v_a2) <> 1
     or (length(v_def) - length(replace(v_def, v_a3, ''))) / length(v_a3) <> 1
     or (length(v_def) - length(replace(v_def, v_a4, ''))) / length(v_a4) <> 1 then
    raise exception 'run_event_tag_link: an anchor does not match exactly once';
  end if;
  execute replace(replace(replace(replace(v_def, v_a4, v_b4), v_a3, v_b3), v_a2, v_b2), v_a1, v_b1);
end
$patch$;

do $verify$
declare
  v_def text := regexp_replace(pg_get_functiondef('api_private.run_event_tag_link(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('api_private.event_tag_link_state' in v_def) = 0
     or position('v_since is null or (e.updated_at > v_since' in v_def) = 0
     or position('tag_aliases' in v_def) = 0
     or position('review_status = ''approved''' in v_def) = 0 then
    raise exception 'run_event_tag_link was not patched as expected';
  end if;
end
$verify$;
