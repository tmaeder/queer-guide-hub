-- Let an anonymous reader file a CORRECTION, not just feedback.
--
-- WHY. The contribute dialog is global chrome, so it knows which page the
-- reader is on; `/submit` never did. That makes "this venue has closed" /
-- "the address is wrong" expressible for the first time. The person best
-- placed to notice is standing outside the building, and requiring an account
-- there loses the report — the same reasoning that already makes feedback
-- anon-capable.
--
-- WHAT THIS DOES AND DOES NOT WIDEN.
--
-- INSERT widens from `content_type = 'feedback'` to
-- `content_type IN ('feedback','correction')`. Nothing else. In particular
-- entity content types (venue / event / product / …) stay closed to anon, and
-- must: those flow through `source-community-submissions` into
-- `ingestion_staging` and from there into the live directory, so an
-- unauthenticated write path to them has nothing but a honeypot in front of
-- it.
--
-- SELECT is deliberately NOT touched. The existing anon read policy is
-- `content_type = 'feedback'` with no owner predicate, which the public
-- `/feedback` board relies on. A correction carries `page_url`, the entity it
-- names and possibly the reporter's email, so it must not become
-- world-readable; leaving the predicate at exactly 'feedback' is what keeps
-- corrections out. (That existing policy also exposes feedback rows' own
-- `data` — including `contact_email` — to anon. Pre-existing, out of scope
-- here, and NOT made worse by this migration; it needs a projecting view,
-- since RLS cannot filter columns.)
--
-- No CHECK is added to `content_type`. The column has never had one and the
-- de-facto vocabulary spans values written by three independent producers,
-- including `hotel`/`product`/`place` which only the Chrome-extension worker
-- emits. A CHECK that misses one silently breaks a live writer, so it needs a
-- `select distinct content_type` against production first and belongs in its
-- own change.
--
-- No pipeline or admin work is required for corrections to be reviewable, and
-- that is a property of two existing filters rather than luck:
--   * `triage_src_submissions` excludes only ('feedback','api_error',
--     'pipeline_failure'), so `correction` appears in /admin/inbox already;
--   * the bridge's TARGET_TABLE has no `correction` key, so a correction is
--     never staged as a new entity — correct, since it is a note about a row
--     that already exists.
-- Both are asserted by tests and verified against production, not assumed.

-- Soft on preconditions: drop whatever is there under either name so this is
-- re-runnable and does not fight a concurrent rename. `IF EXISTS` rather than
-- an exact-state assertion — a migration that aborts because another session
-- legitimately moved something takes every migration queued behind it down
-- with it.
drop policy if exists community_submissions_anon_insert_feedback
  on public.community_submissions;
drop policy if exists community_submissions_anon_insert_public_reports
  on public.community_submissions;

-- Renamed off "_feedback": a policy called `..._insert_feedback` that also
-- permits corrections is a comment that outlived its truth, in a place where
-- the cost of misreading it is a wrong belief about who can write what.
create policy community_submissions_anon_insert_public_reports
  on public.community_submissions
  for insert to anon
  with check (content_type in ('feedback', 'correction'));

comment on policy community_submissions_anon_insert_public_reports
  on public.community_submissions is
  'Anonymous readers may file feedback and corrections only. Both are proposals '
  'that land in a human review queue and change nothing on their own. Entity '
  'content types stay authenticated-only because they reach the live directory '
  'through ingestion_staging.';

-- Hard on postconditions: assert the state this file exists to reach, so a
-- partial apply fails loudly instead of leaving a half-open door.
do $verify$
declare
  v_insert_check text;
  v_select_using text;
  v_bad          int;
begin
  select pg_get_expr(pol.polwithcheck, pol.polrelid)
    into v_insert_check
  from pg_policy pol
  where pol.polrelid = 'public.community_submissions'::regclass
    and pol.polname  = 'community_submissions_anon_insert_public_reports';

  if v_insert_check is null then
    raise exception 'anon insert policy missing after apply';
  end if;

  -- Both permitted values present...
  if position('feedback' in v_insert_check) = 0
     or position('correction' in v_insert_check) = 0 then
    raise exception 'anon insert policy does not permit both feedback and correction: %',
      v_insert_check;
  end if;

  -- ...and nothing else. The whole point is a NARROW widening, so an entity
  -- content type appearing here is the failure mode worth catching.
  select count(*) into v_bad
  from (values ('venue'), ('event'), ('product'), ('personality'), ('hotel'),
               ('news'), ('tag'), ('place')) as t(ct)
  where position(t.ct in v_insert_check) > 0;
  if v_bad <> 0 then
    raise exception 'anon insert policy leaked % entity content type(s): %',
      v_bad, v_insert_check;
  end if;

  -- The read side must still be feedback-only, or corrections become
  -- world-readable along with the reporter's email.
  select pg_get_expr(pol.polqual, pol.polrelid)
    into v_select_using
  from pg_policy pol
  where pol.polrelid = 'public.community_submissions'::regclass
    and pol.polname  = 'community_submissions_anon_read_feedback';

  if v_select_using is null then
    raise exception 'anon read policy missing — expected it untouched by this migration';
  end if;
  if position('correction' in v_select_using) > 0 then
    raise exception 'anon read policy now exposes corrections: %', v_select_using;
  end if;

  -- Anon has table-level UPDATE/DELETE grants on this table (RLS is what
  -- contains them), so the absence of a matching policy is load-bearing.
  select count(*) into v_bad
  from pg_policy pol
  join pg_roles r on r.oid = any(pol.polroles)
  where pol.polrelid = 'public.community_submissions'::regclass
    and r.rolname = 'anon'
    and pol.polcmd in ('w', 'd', '*');
  if v_bad <> 0 then
    raise exception 'anon gained % update/delete/all policy(ies) on community_submissions', v_bad;
  end if;

  raise notice 'anon may insert feedback + correction; reads stay feedback-only';
end
$verify$;
