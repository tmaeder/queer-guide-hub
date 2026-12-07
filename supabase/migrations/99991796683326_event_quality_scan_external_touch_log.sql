-- event_quality_scan 'all' selector: stop aggregating every non-scan issue.
--
-- The full selector (every 15 min) re-assesses an event when an issue raised by
-- another detector was touched after the event's last assessment:
--   ns.touched_at > qc.assessed_at, where ns.touched_at is the max over the
--   event's issues with detector <> 'event-quality-scan' of
--   greatest(last_seen_at, resolved_at, reviewed_at).
-- Computing ns read all of event_quality_issues (15,650 buffers, 51,694 rows,
-- 40,271 events) on every run. Measured 2026-12-07: 181 events can satisfy it.
--
-- api_private.event_quality_external_touch is an append-only log of
-- (event_id, touch value) written by a row trigger whenever a non-scan issue is
-- inserted or its event/detector/touch fields change. ns is now computed only
-- for events that have a log row. That gives the same result:
--   - an event satisfies the arm only through some current non-scan issue i
--     with touch(i) > assessed_at; i's current touch value was written by an
--     insert or update, which logged (event_id, touch(i)) - or it existed at
--     migration time and is in the backfill;
--   - a log row (e, v) is pruned only when v <= qc.assessed_at of e, and
--     assessed_at only increases (only this scan writes it, as its start time,
--     and runs are serialised by an advisory lock), so a pruned row can never
--     satisfy the arm again;
--   - ns itself is still computed exactly from event_quality_issues for the
--     logged events, so extra log rows select nothing extra.
-- No unique key, so writers never wait on each other's log rows.
--
-- Checked on prod in a rolled-back transaction, old and new selector compared
-- in one statement (one snapshot): identical before and after touching 40
-- events' issues, un-reviewing 10 and deleting 5 (61 selected, 40 of them only
-- through this arm). The arm costs ~7 buffers per logged event (481 logged:
-- 3,236 buffers, 63 ms) instead of 15,650.
--
-- CREATE TRIGGER takes a SHARE ROW EXCLUSIVE lock on event_quality_issues; the
-- lock is acquired with a short lock_timeout and retried so a long cron writer
-- cannot hold db push. The backfill runs while that lock is held, so no write
-- can fall between the backfill and the trigger.
--
-- functiondef-assert-ok: the patch counts anchors in the raw definition it
-- rewrites; presence checks run on a comment-stripped copy.

create table if not exists api_private.event_quality_external_touch (
  event_id uuid not null,
  touched_at timestamptz not null
);
create index if not exists event_quality_external_touch_event_idx
  on api_private.event_quality_external_touch (event_id);
revoke all on api_private.event_quality_external_touch from public, anon, authenticated;

create or replace function api_private.log_event_quality_external_touch()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  insert into api_private.event_quality_external_touch (event_id, touched_at)
  values (new.event_id, greatest(new.last_seen_at, coalesce(new.resolved_at, 'epoch'::timestamptz),
                                 coalesce(new.reviewed_at, 'epoch'::timestamptz)));
  return null;
end
$$;
revoke all on function api_private.log_event_quality_external_touch() from public, anon, authenticated;

do $trg$
declare
  v_attempt int := 0;
  v_lock_timeout text := current_setting('lock_timeout');
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      perform set_config('lock_timeout', '2s', true);
      lock table public.event_quality_issues in share row exclusive mode;
      exit;
    exception when lock_not_available then
      if v_attempt >= 60 then
        raise;
      end if;
      perform pg_sleep(1);
    end;
  end loop;
  perform set_config('lock_timeout', v_lock_timeout, true);

  drop trigger if exists event_quality_issue_external_touch_ins on public.event_quality_issues;
  create trigger event_quality_issue_external_touch_ins
    after insert on public.event_quality_issues
    for each row
    when (new.detector <> 'event-quality-scan')
    execute function api_private.log_event_quality_external_touch();

  drop trigger if exists event_quality_issue_external_touch_upd on public.event_quality_issues;
  create trigger event_quality_issue_external_touch_upd
    after update on public.event_quality_issues
    for each row
    when (new.detector <> 'event-quality-scan'
      and (new.event_id, new.detector, new.last_seen_at, new.resolved_at, new.reviewed_at)
        is distinct from (old.event_id, old.detector, old.last_seen_at, old.resolved_at, old.reviewed_at))
    execute function api_private.log_event_quality_external_touch();

  -- Backfill: every event whose current non-scan max can still select it.
  delete from api_private.event_quality_external_touch;
  insert into api_private.event_quality_external_touch (event_id, touched_at)
  select ns.event_id, ns.touched_at
    from (
      select qi.event_id,
             max(greatest(qi.last_seen_at, coalesce(qi.resolved_at, 'epoch'::timestamptz),
                          coalesce(qi.reviewed_at, 'epoch'::timestamptz))) as touched_at
        from public.event_quality_issues qi
       where qi.detector <> 'event-quality-scan'
       group by qi.event_id
    ) ns
    left join public.event_quality_current qc on qc.event_id = ns.event_id
   where qc.event_id is null or ns.touched_at > qc.assessed_at;
end
$trg$;

-- Patch the scan in place: prune the log, then compute ns only for logged events.
do $patch$
declare
  v_sig regprocedure := to_regprocedure('api_private.run_event_quality_scan(integer,text,boolean)');
  v_def text;
  v_from text;
  v_count int;
  i int;
  v_ok boolean := true;
  v_pairs text[][] := array[
    array[
'  else
    v_ids := array(
    with ns as (',
'  else
    if not p_dry_run then
      -- A logged touch at or before the last assessment can never select the
      -- event again (assessed_at only increases).
      delete from api_private.event_quality_external_touch t
       where not exists (select 1 from public.events e where e.id = t.event_id)
          or exists (select 1 from public.event_quality_current qc
                      where qc.event_id = t.event_id and t.touched_at <= qc.assessed_at);
    end if;
    v_ids := array(
    with ns as ('],
    array[
'      where qi.detector<>''event-quality-scan''
      group by qi.event_id),',
'      where qi.detector<>''event-quality-scan''
        and qi.event_id in (select t.event_id from api_private.event_quality_external_touch t)
      group by qi.event_id),']
  ];
begin
  if v_sig is null then
    raise notice 'event_quality_scan_external_touch_log: scan function absent, skipped';
    return;
  end if;
  v_def := pg_get_functiondef(v_sig);
  if strpos(regexp_replace(v_def, '--[^\n]*', '', 'g'), 'api_private.event_quality_external_touch t)') > 0 then
    raise notice 'event_quality_scan_external_touch_log: already patched, skipped';
    return;
  end if;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_from := v_pairs[i][1];
    v_count := (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from);
    if v_count <> 1 then
      raise notice 'event_quality_scan_external_touch_log: anchor % found % times, scan left unchanged', i, v_count;
      v_ok := false;
      exit;
    end if;
    v_def := replace(v_def, v_from, v_pairs[i][2]);
  end loop;
  if v_ok then
    execute v_def;
  end if;
end
$patch$;

do $verify$
declare
  v_code text;
  v_res jsonb;
begin
  if (select count(*) from pg_trigger
       where tgrelid = 'public.event_quality_issues'::regclass
         and tgname in ('event_quality_issue_external_touch_ins', 'event_quality_issue_external_touch_upd')
         and tgenabled <> 'D') <> 2 then
    raise exception 'event_quality_scan_external_touch_log: triggers missing';
  end if;

  -- The log must hold every event the old arm would select right now.
  if exists (
    select 1
      from (
        select qi.event_id,
               max(greatest(qi.last_seen_at, coalesce(qi.resolved_at, 'epoch'::timestamptz),
                            coalesce(qi.reviewed_at, 'epoch'::timestamptz))) as touched_at
          from public.event_quality_issues qi
         where qi.detector <> 'event-quality-scan'
         group by qi.event_id
      ) ns
      join public.event_quality_current qc on qc.event_id = ns.event_id
     where ns.touched_at > qc.assessed_at
       and not exists (select 1 from api_private.event_quality_external_touch t where t.event_id = ns.event_id)
  ) then
    raise exception 'event_quality_scan_external_touch_log: backfill misses an event';
  end if;

  if to_regprocedure('api_private.run_event_quality_scan(integer,text,boolean)') is not null then
    v_code := regexp_replace(pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure), '--[^\n]*', '', 'g');
    if strpos(v_code, 'api_private.event_quality_external_touch t)') > 0 then
      v_res := api_private.run_event_quality_scan(5, 'all', true);
      if not (v_res ? 'assessed' or v_res ? 'skipped') then
        raise exception 'event_quality_scan_external_touch_log: unexpected scan result %', v_res;
      end if;
    else
      raise notice 'event_quality_scan_external_touch_log: scan not patched (anchors changed)';
    end if;
  end if;
end
$verify$;
