-- Run the event gap enrollment scan at most every 30 minutes per lane.
--
-- claim_event_gaps() starts every claim by scanning events for gaps and
-- upserting them into event_gap_queue (the "enrollment"), then claims from
-- the queue. Measured on prod 2026-12-12 for the image lane: the enrollment
-- SELECT took 9.4 s (it reads ~17k-92k event rows plus subplans to keep 4),
-- the queue scan 4.1 s, and the whole claim 13-20 s against a 20 s limit,
-- which is why event_image_backfill kept auto-pausing (see 99991797068181).
--
-- Re-scanning on every claim buys nothing: the queue already holds far more
-- due work than the workers drain. At the time of measurement:
--
--   lane     queued   due now
--   image    10,176    9,326
--   content  22,701   20,747
--
-- while event_image_backfill claims 4 per 5 minutes and event-agentic-enrich
-- a few per hour. So enrollment now runs only when the lane has not enrolled
-- in the last 30 minutes, and then enrolls up to 200 events in the same
-- priority order instead of p_limit. A claim for explicit p_event_ids always
-- enrolls them (the admin "fill this event" path), and dry runs are unchanged.
--
-- The throttle is a one-row-per-lane table claimed atomically with
-- INSERT ... ON CONFLICT DO UPDATE ... WHERE, so two concurrent claims cannot
-- both run the scan. Nothing else reads the table.
--
-- The body is PATCHED from pg_get_functiondef with exactly-once anchors, not
-- restated, so nothing else in it can be reverted by this file; it keeps its
-- SET clauses (search_path, force_custom_plan, statement_timeout).
--
-- functiondef-assert-ok: the patch block reads the LIVE body and re-executes it, so
-- its comments must survive; stripping them would drop them from the new
-- definition and could break the anchors. The 'already throttled' test reads
-- event_gap_enrollment_state, which no comment in claim_event_gaps mentions
-- (0 occurrences in the live definition, 2026-12-12).
--
-- Undo: restore the function from 99991792964383 / its successors and drop
-- event_gap_enrollment_state.

create table if not exists public.event_gap_enrollment_state (
  lane        text primary key check (lane in ('content', 'image')),
  enrolled_at timestamptz not null
);

alter table public.event_gap_enrollment_state enable row level security;
revoke all on public.event_gap_enrollment_state from public, anon, authenticated;

comment on table public.event_gap_enrollment_state is
  'Last time claim_event_gaps() ran its enrollment scan per lane; throttles the scan to once per 30 minutes (99991797068558).';

do $patch$
declare
  v_def    text;
  v_anchor text;
  v_new    text;
  v_pairs  text[][];
  i        int;
begin
  select pg_get_functiondef('public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure)
    into v_def;

  if position('event_gap_enrollment_state' in v_def) > 0 then
    raise notice 'claim_event_gaps already throttled; left alone';
    return;
  end if;

  v_pairs := array[
    -- 1. a variable for the throttle decision
    array[
      E'#variable_conflict use_column\nbegin\n',
      E'#variable_conflict use_column\ndeclare\n v_enroll boolean;\nbegin\n'
    ],
    -- 2. decide, then gate the enrollment block on it
    array[
      E' if not p_dry_run then\n   insert into public.event_gap_queue as q(event_id,lane,input_hash)',
      E' -- Enrollment throttle (99991797068558): scan at most every 30 minutes per\n'
      || E' -- lane, always for explicit p_event_ids.\n'
      || E' v_enroll := p_event_ids is not null;\n'
      || E' if not p_dry_run and not v_enroll then\n'
      || E'   insert into public.event_gap_enrollment_state as st(lane,enrolled_at) values (p_lane,now())\n'
      || E'   on conflict (lane) do update set enrolled_at=now()\n'
      || E'     where st.enrolled_at < now() - interval ''30 minutes''\n'
      || E'   returning true into v_enroll;\n'
      || E'   v_enroll := coalesce(v_enroll, false);\n'
      || E' end if;\n'
      || E' if not p_dry_run and v_enroll then\n   insert into public.event_gap_queue as q(event_id,lane,input_hash)'
    ],
    -- 3. enroll a larger batch when it does run (only the enrollment's LIMIT
    --    is followed by ON CONFLICT, so this anchor is unique)
    array[
      E'   limit greatest(0,least(coalesce(p_limit,8),40))\n   on conflict(event_id,lane) do update',
      E'   limit case when p_event_ids is not null then greatest(0,least(coalesce(p_limit,8),40)) else 200 end\n   on conflict(event_id,lane) do update'
    ]
  ];

  for i in 1 .. array_length(v_pairs, 1) loop
    v_anchor := v_pairs[i][1];
    v_new    := v_pairs[i][2];
    if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'claim_event_gaps: anchor % does not occur exactly once', i;
    end if;
    v_def := replace(v_def, v_anchor, v_new);
  end loop;

  execute v_def;
end
$patch$;

notify pgrst, 'reload schema';

do $verify$
declare
  v_src text;
  v_cfg text[];
begin
  select p.prosrc, p.proconfig into v_src, v_cfg
    from pg_proc p
   where p.oid = 'public.claim_event_gaps(text,uuid,integer,uuid[],boolean)'::regprocedure;

  if position('if not p_dry_run and v_enroll then' in v_src) = 0
     or position('insert into public.event_gap_enrollment_state' in v_src) = 0
     or position($q$where st.enrolled_at < now() - interval '30 minutes'$q$ in v_src) = 0
     or position('v_enroll := p_event_ids is not null;' in v_src) = 0 then
    raise exception 'claim_event_gaps enrollment is not throttled';
  end if;

  if not ('plan_cache_mode=force_custom_plan' = any(v_cfg)) then
    raise exception 'claim_event_gaps lost force_custom_plan';
  end if;
end
$verify$;
