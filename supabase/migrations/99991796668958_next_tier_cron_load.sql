-- Cut DB time of the next tier of pg_cron jobs.
--
-- Measured on prod 2026-12-07 (cron.job_run_details, 24h DB seconds; isolated
-- run timed in a transaction forced to roll back):
--
--   marketplace-quality-dimensions  */5   10.5k s  every run "changed" 500 rows
--     and `remaining` sat at 62,058 for hours: all 62,058 active listings were
--     due, and the same 500 lowest ids were re-scored every run. Cause:
--     marketplace_mark_quality_dirty() compares NEW.content_rating with
--     OLD.content_rating, and content_rating is a GENERATED column, so in a
--     BEFORE trigger NEW.content_rating is NULL. Every UPDATE of every listing,
--     including the worker's own, set quality_dimensions_due=true again.
--     Fix: compare subcategory instead (content_rating is generated from
--     subcategory, title, description; the other two are already compared).
--     Dry run: remaining 62,058 -> 61,558, 0 of 500 rows re-armed. The backlog
--     drains in ~31 h at the every-15-min cadence PR #6329 set; after that a
--     run reads the partial due-index and is near-instant.
--
--   event_completeness_recompute    hourly 4.0k s  rescored 53-96 events/run
--     with pending=0, but scanned all events twice (pick + pending recount).
--     When fewer than p_batch rows changed, pending is 0 by construction, so
--     the second scan is skipped. Every 3 hours: ~150 rescores per run against
--     a batch of 6,000.
--
--   gate_snapshots_refresh          was every 10 min (10.7k s, ~80-100 s/run);
--     PR #6329 moved it to every 30 min. CI accepts a snapshot only while it is
--     under 30 min old (SNAPSHOT_MAX_AGE_MIN) and the refresh itself takes
--     ~90 s, so just before each refresh the snapshot is 31-32 min old and
--     every PR's Critical data-quality gates fall back to the live RPCs, which
--     hit the 8 s limit (seen on this PR at 18:14). Every 20 min keeps the
--     worst case at ~22 min: ~5.3k s/day.
--
--   admin_review_counts_refresh     */10   4.9k s  ~34 s/run, admin badges
--     only. Every 20 min; the health warning threshold moves with it.
--
-- Not changed here: event_venue_link,
-- marketplace_facet_base_refresh, venue_thin_page_recompute and the
-- quality-dimensions cadence were already slowed by PR #6329 (applied live);
-- i18n_translation_dispatch (its 15 s average was queueing: the function
-- measured 0.6 s, and ~1 s per run once contention dropped);
-- review_worklist_refresh (every 15 min, PR #6329); the email_* jobs (each
-- function gates on its own registry row, so merging them needs a registry
-- redesign).
--
-- The registry is canonical: each admin_automations row is updated and the
-- live cron job is aligned in the same statement.

do $patch$
declare
  v_src  text;
  v_code text;
begin
  -- 1. Dirty trigger: stop comparing a generated column.
  v_src := pg_get_functiondef('public.marketplace_mark_quality_dirty()'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.marketplace_mark_quality_dirty()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('NEW.content_rating' in v_code) > 0 then
    if (length(v_code) - length(replace(v_code, 'NEW.content_rating', ''))) / length('NEW.content_rating') <> 1
       or (length(v_code) - length(replace(v_code, 'OLD.content_rating', ''))) / length('OLD.content_rating') <> 1 then
      raise exception 'marketplace_mark_quality_dirty: content_rating not found exactly once per row';
    end if;
    execute replace(replace(v_src, 'NEW.content_rating', 'NEW.subcategory'),
                    'OLD.content_rating', 'OLD.subcategory');
  end if;

  -- 2. Completeness recompute: skip the pending recount when the batch was not full.
  v_src := pg_get_functiondef('public.run_event_completeness_recompute(integer)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.run_event_completeness_recompute(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('if v_changed >= greatest(p_batch, 0) then' in v_code) = 0 then
    if (length(v_code) - length(replace(v_code, '  select count(*) into v_pending', ''))) / length('  select count(*) into v_pending') <> 1
       or (length(v_code) - length(replace(v_code, 'e.organizer_contact, e.end_date);', ''))) / length('e.organizer_contact, e.end_date);') <> 1 then
      raise exception 'run_event_completeness_recompute: pending recount anchor not found exactly once';
    end if;
    v_src := replace(v_src, '  select count(*) into v_pending',
      '  -- Fewer changes than the batch means the pick saw every mismatch.' || chr(10) ||
      '  if v_changed >= greatest(p_batch, 0) then' || chr(10) ||
      '  select count(*) into v_pending');
    v_src := replace(v_src, 'e.organizer_contact, e.end_date);',
      'e.organizer_contact, e.end_date);' || chr(10) || '  end if;');
    execute v_src;
  end if;
end
$patch$;

do $schedule$
declare
  r record;
begin
  for r in
    select * from (values
      ('gate_snapshots_refresh',         '3-59/20 * * * *'),
      ('admin_review_counts_refresh',    '11-59/20 * * * *'),
      ('event_completeness_recompute',   '35 */3 * * *')
    ) as v(slug, sched)
  loop
    update public.admin_automations
       set schedule = r.sched, updated_at = now()
     where slug = r.slug and schedule is distinct from r.sched;

    perform cron.alter_job(j.jobid, schedule => r.sched)
       from public.admin_automations a
       join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
      where a.slug = r.slug
        and j.schedule is distinct from r.sched;
  end loop;
end
$schedule$;

do $verify$
declare v_bad int;
begin
  if position('content_rating' in regexp_replace(pg_get_functiondef('public.marketplace_mark_quality_dirty()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise exception 'marketplace_mark_quality_dirty still compares the generated content_rating column';
  end if;
  if position('if v_changed >= greatest(p_batch, 0) then'
              in regexp_replace(pg_get_functiondef('public.run_event_completeness_recompute(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'run_event_completeness_recompute still recounts pending unconditionally';
  end if;

  -- A fresh or snapshot database may carry neither row; only a row that
  -- exists and still holds another schedule is a failure.
  select count(*) into v_bad
    from (values
      ('gate_snapshots_refresh',         '3-59/20 * * * *'),
      ('admin_review_counts_refresh',    '11-59/20 * * * *'),
      ('event_completeness_recompute',   '35 */3 * * *')
    ) as v(slug, sched)
    left join public.admin_automations a on a.slug = v.slug
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', v.slug)
   where (a.slug is not null and a.schedule is distinct from v.sched)
      or (j.jobid is not null and j.schedule is distinct from v.sched);
  if v_bad <> 0 then
    raise exception 'next tier cron load: % schedule(s) not applied', v_bad;
  end if;
end
$verify$;
