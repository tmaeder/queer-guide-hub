-- Members check venues we only presume are closed (2026-12-25).
--
-- `presumed_closed` is a machine guess (dead website, no recent source). A
-- member who was there can say open / closed / not sure. An answer is evidence
-- only: it never changes the venue. An admin sees the counts and the notes in
-- the review inbox and confirms before closure_status changes.
--
-- Privacy. An answer says "this person was at a queer venue".
--   * The table lives in api_private, which PostgREST does not expose, with RLS
--     on and no grant to any API role. The functions below are the only way in.
--   * Nobody is told who answered, admins included: the admin function returns
--     answer, note, link and month, never an id or an exact time.
--   * The inbox row (copied into caches, and read by review automation) carries
--     counts only. Notes stay in this table.
--   * Not offered where location_is_high_risk() holds, or where the country is
--     unknown.
--   * Deleted 30 days after a decision, after 12 months otherwise, and at once
--     if the country becomes high-risk.
--
-- Why not the two existing stores:
--   * run_review_queue_close_unactionable rejects every open entity_review_queue
--     row of a venue with closed_at, which every presumed_closed venue has. The
--     decision is logged there once it is made.
--   * An 'alive' row in entity_existence_signals can reopen a venue by itself.
set local lock_timeout = '5s';

-- ===== 1. storage =====
create table api_private.venue_status_reports (
  venue_id    uuid not null references public.venues(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  answer      text not null check (answer in ('open','closed','not_sure')),
  note        text check (char_length(note) <= 500),
  link        text check (char_length(link) <= 500 and link ~ '^https?://[^[:space:]]+$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- Set when an admin has decided on this answer; cleared when it changes.
  reviewed_at timestamptz,
  primary key (venue_id, user_id)
);
create index venue_status_reports_user on api_private.venue_status_reports (user_id, updated_at desc);
alter table api_private.venue_status_reports enable row level security;
revoke all on api_private.venue_status_reports from public, anon, authenticated, service_role;
comment on table api_private.venue_status_reports is
  'Private member answers on presumed_closed venues. Reveals a visit to a queer venue: never expose user_id or exact times, not even to admins.';

-- One answer per member and place. Resolves merged venues on read, so a merge
-- keeps the evidence and an unmerge needs nothing restored.
create view api_private.venue_status_reports_current with (security_invoker = true) as
select distinct on (coalesce(v.duplicate_of_id, v.id), r.user_id)
       coalesce(v.duplicate_of_id, v.id) as venue_id,
       r.answer, r.note, r.link, r.updated_at, r.reviewed_at
  from api_private.venue_status_reports r
  join public.venues v on v.id = r.venue_id
 order by coalesce(v.duplicate_of_id, v.id), r.user_id, r.updated_at desc;
revoke all on api_private.venue_status_reports_current from public, anon, authenticated, service_role;

-- ===== 2. member side =====
create function api_private.venue_status_check_open(p_venue_id uuid)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select exists (
    select 1
      from public.venues v
      left join public.cities c on c.id = v.city_id
     where v.id = p_venue_id
       and v.closure_status = 'presumed_closed'
       and v.duplicate_of_id is null
       and v.review_status is distinct from 'archived'
       and coalesce(v.country_id, c.country_id) is not null
       and not coalesce(public.location_is_high_risk(coalesce(v.country_id, c.country_id), v.city_id), true)
  );
$fn$;

create function api_private.venue_status_member_ok(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select exists (select 1 from auth.users u
                  where u.id = p_user_id and u.created_at <= now() - interval '7 days');
$fn$;

create function api_private.get_my_venue_status_report(p_venue_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  v_user uuid := auth.uid();
  v_row api_private.venue_status_reports;
begin
  if v_user is null
     or not api_private.venue_status_member_ok(v_user)
     or not api_private.venue_status_check_open(p_venue_id) then
    return jsonb_build_object('eligible', false);
  end if;
  select * into v_row from api_private.venue_status_reports
   where venue_id = p_venue_id and user_id = v_user;
  return jsonb_build_object('eligible', true, 'answer', v_row.answer, 'note', v_row.note, 'link', v_row.link);
end
$fn$;

create function api_private.submit_venue_status_report(p_venue_id uuid, p_answer text, p_note text, p_link text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_user uuid := auth.uid();
  v_note text := nullif(btrim(p_note), '');
  v_link text := nullif(btrim(p_link), '');
begin
  if v_user is null then
    raise exception 'Sign in to answer' using errcode = '42501';
  end if;
  if p_answer is null or p_answer not in ('open','closed','not_sure') or char_length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if char_length(v_link) > 500 or v_link !~ '^https?://[^[:space:]]+$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_link');
  end if;
  if not api_private.venue_status_member_ok(v_user)
     or not api_private.venue_status_check_open(p_venue_id) then
    return jsonb_build_object('ok', false, 'reason', 'unavailable');
  end if;

  -- One member at a time, so parallel calls cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended('venue_status_report:' || v_user::text, 0));
  if (select count(*) from api_private.venue_status_reports
       where user_id = v_user and venue_id <> p_venue_id
         and updated_at > now() - interval '24 hours') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  insert into api_private.venue_status_reports as r (venue_id, user_id, answer, note, link)
  values (p_venue_id, v_user, p_answer, v_note, v_link)
  on conflict (venue_id, user_id) do update
     set answer = excluded.answer, note = excluded.note, link = excluded.link,
         updated_at = now(), reviewed_at = null
   where (r.answer, r.note, r.link) is distinct from (excluded.answer, excluded.note, excluded.link);
  return jsonb_build_object('ok', true);
end
$fn$;

create function api_private.withdraw_venue_status_report(p_venue_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null then
    raise exception 'Sign in to withdraw an answer' using errcode = '42501';
  end if;
  delete from api_private.venue_status_reports where venue_id = p_venue_id and user_id = auth.uid();
  return jsonb_build_object('ok', true);
end
$fn$;

-- ===== 3. admin side =====
create function api_private.admin_venue_status_reports(p_venue_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not coalesce(public.has_role_jwt('admin'::public.app_role), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'open', count(*) filter (where answer = 'open'),
      'closed', count(*) filter (where answer = 'closed'),
      'not_sure', count(*) filter (where answer = 'not_sure'),
      -- Ordered by month and text, not by time, so the order says nothing either.
      'comments', coalesce(jsonb_agg(
        jsonb_build_object('answer', answer, 'note', note, 'link', link,
                           'month', to_char(updated_at, 'YYYY-MM'))
        order by to_char(updated_at, 'YYYY-MM') desc, answer, note, link)
        filter (where note is not null or link is not null), '[]'::jsonb))
      from api_private.venue_status_reports_current
     where venue_id = p_venue_id
  );
end
$fn$;

-- Called from admin_review_action, which has locked the venue and re-checked
-- that the item is still pending. p_outcome: open | permanently_closed | unclear.
create function api_private.decide_venue_status_reports(p_venue_id uuid, p_outcome text, p_source text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_actor uuid := auth.uid();
  v_source text := nullif(btrim(p_source), '');
  v_counts jsonb;
begin
  if v_actor is null or not coalesce(public.has_role_jwt('admin'::public.app_role), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_outcome is null or p_outcome not in ('open','permanently_closed','unclear') then
    raise exception 'Choose open or permanently closed' using errcode = '22023';
  end if;
  if v_source !~ '^https?://[^[:space:]]+$' then
    raise exception 'The source must be a web link' using errcode = '22023';
  end if;
  perform 1 from public.venues
   where id = p_venue_id and closure_status = 'presumed_closed' and duplicate_of_id is null for update;
  if not found then
    raise exception 'This venue is no longer presumed closed. Refresh the queue.' using errcode = '40001';
  end if;

  select jsonb_build_object('kind', 'member_checks',
           'open', count(*) filter (where answer = 'open'),
           'closed', count(*) filter (where answer = 'closed'),
           'not_sure', count(*) filter (where answer = 'not_sure'))
    into v_counts
    from api_private.venue_status_reports_current where venue_id = p_venue_id;

  if p_outcome <> 'unclear' then
    -- venues_zz_closure_sync derives closed_at and seo_indexable.
    update public.venues
       set closure_status = p_outcome,
           closure_source = case when p_outcome = 'open' then null else coalesce(v_source, closure_source) end,
           closed_on = case when p_outcome = 'open' then null else closed_on end,
           closed_on_precision = case when p_outcome = 'open' then null else closed_on_precision end,
           needs_attention = false,
           updated_at = now()
     where id = p_venue_id;

    if p_outcome = 'open' then
      -- A dated sighting. Without it the nightly closure job may close the venue
      -- again after the next failed link check; with it the job waits 90 days.
      -- venue_sources is publicly readable, so it does not mention members.
      insert into public.venue_sources (venue_id, source_slug, source_entity_id, source_url, payload,
                                        confidence, is_primary, first_seen_at, last_seen_at)
      values (p_venue_id, 'admin-check', p_venue_id::text, v_source,
              jsonb_build_object('note', 'confirmed open by an admin'), 0.9, false, now(), now())
      on conflict (source_slug, source_entity_id) do update
         set venue_id = excluded.venue_id, source_url = excluded.source_url, last_seen_at = excluded.last_seen_at;
      update public.venue_closed_audit set reverted_at = now()
       where venue_id = p_venue_id and reverted_at is null;
      update public.entity_existence_audit set reverted_at = now(), reverted_by = v_actor
       where entity_type = 'venue' and entity_id = p_venue_id and action = 'archive' and reverted_at is null;
    end if;

    -- Decision log. A reviewed closure_status row is also what the nightly job
    -- respects until it has re-checked the link.
    update public.entity_review_queue
       set status = 'superseded', reviewer_id = v_actor, reviewed_at = now(),
           reviewer_note = 'Decided from member checks'
     where entity_type = 'venue' and entity_id = p_venue_id and field = 'closure_status' and status = 'open';
    insert into public.entity_review_queue
      (entity_type, entity_id, field, proposed_value, citations, model, status, reviewer_id, reviewed_at, reviewer_note)
    values ('venue', p_venue_id, 'closure_status', jsonb_build_object('value', p_outcome),
            jsonb_build_array(v_counts) || case when v_source is null then '[]'::jsonb
              else jsonb_build_array(jsonb_build_object('url', v_source)) end,
            'member-checks', 'approved', v_actor, now(), p_note);
  end if;

  update api_private.venue_status_reports r set reviewed_at = now()
    from public.venues v
   where v.id = r.venue_id and coalesce(v.duplicate_of_id, v.id) = p_venue_id and r.reviewed_at is null;
  return jsonb_build_object('ok', true, 'outcome', p_outcome);
end
$fn$;

-- One row per venue with an undecided open/closed answer. Counts only.
create view public.admin_review_src_venue_status_reports with (security_invoker = true) as
select v.id::uuid as id,
       'venue-status-reports'::text as queue_type,
       'venues'::text as content_type,
       v.name::text as title,
       concat_ws(' · ', r.n_open || ' open', r.n_closed || ' closed', r.n_not_sure || ' not sure')::text as subtitle,
       'pending'::text as status,
       null::numeric as confidence_score,
       r.since::timestamptz as created_at,
       'venue-status-reports'::text as source,
       v.id::uuid as entity_id,
       'venues'::text as entity_table,
       false::boolean as has_diff,
       null::uuid as reporter_id,
       jsonb_build_object('workflow', 'venue-status-reports',
         'open', r.n_open, 'closed', r.n_closed, 'not_sure', r.n_not_sure,
         'city', v.city, 'country', v.country, 'website', v.website)::jsonb as meta,
       null::text as flag_type,
       '{}'::jsonb as risk_flags
  from public.venues v
  join (select venue_id,
               count(*) filter (where answer = 'open') as n_open,
               count(*) filter (where answer = 'closed') as n_closed,
               count(*) filter (where answer = 'not_sure') as n_not_sure,
               date_trunc('month', min(updated_at)) as since
          from api_private.venue_status_reports_current
         group by venue_id
        having bool_or(reviewed_at is null and answer <> 'not_sure')) r on r.venue_id = v.id
 where v.closure_status = 'presumed_closed' and v.duplicate_of_id is null
   and v.review_status is distinct from 'archived';
revoke all on public.admin_review_src_venue_status_reports from public, anon, authenticated, service_role;

-- risk 'safety': a person decides, never a bulk action. No SLA: created_at is
-- only a month.
insert into public.admin_review_sources (queue_key, view_name, label, min_role, risk, sla_hours, priority_weight, lock_table)
values ('venue-status-reports', 'admin_review_src_venue_status_reports', 'Member checks', 'admin', 'safety', null, 45, 'venues');

do $wire$
declare
  v_def text := pg_get_functiondef('api_private.admin_review_action(text,uuid,text,text,boolean,jsonb)'::regprocedure);
  v_anchor text := $a$when 'venue-kind' then$a$;
  v_branch text := $b$when 'venue-status-reports' then
    v_result:=api_private.decide_venue_status_reports(p_item_id,
     case when p_action='approve' then nullif(p_payload->>'closure_status','') else 'unclear' end,
     p_payload->>'closure_source',p_notes);
   $b$;
begin
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'admin_review_action: venue-kind branch not found exactly once';
  end if;
  execute replace(v_def, v_anchor, v_branch || v_anchor);
end
$wire$;

-- Machine paths already refuse a queue they do not know (jev_apply raises
-- mandatory_human_workflow). Naming it saves the pointless attempts, so a
-- changed anchor is only a notice here.
do $machine$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
      ('api_private.jev_context(uuid,boolean)', $a$'feedback','trip-geography']$a$, $b$'feedback','trip-geography','venue-status-reports']$b$),
      ('api_private.run_review_default_deny(integer,boolean)', $a$'editorial','association-membership']$a$, $b$'editorial','association-membership','venue-status-reports']$b$)
    ) x(fn, anchor, replacement)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, r.anchor, ''))) / length(r.anchor) = 1 then
      execute replace(v_def, r.anchor, r.replacement);
    else
      raise notice '%: human-only list changed, member checks not added to it', r.fn;
    end if;
  end loop;
end
$machine$;

-- ===== 4. data portability and retention =====
-- Deleting an account removes its answers through the foreign key. Anonymising
-- keeps the auth row, so the daily purge removes those answers.
do $export$
declare
  v_def text := pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure);
  v_anchor text := $a$'venue_checkins',$a$;
begin
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'export_my_data: venue_checkins key not found exactly once';
  end if;
  execute replace(v_def, v_anchor,
    $b$'venue_status_reports', (select jsonb_agg(to_jsonb(x)) from api_private.venue_status_reports x where x.user_id = p_user_id),
    $b$ || v_anchor);
end
$export$;

create function api_private.run_venue_status_report_purge()
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_deleted integer;
begin
  -- Decided elsewhere (CMS, nightly job): the 30 days start now.
  update api_private.venue_status_reports r set reviewed_at = now()
    from public.venues v left join public.venues k on k.id = v.duplicate_of_id
   where v.id = r.venue_id and r.reviewed_at is null
     and coalesce(k.closure_status, v.closure_status) <> 'presumed_closed';
  delete from api_private.venue_status_reports r
   using public.venues v left join public.cities c on c.id = v.city_id
   where v.id = r.venue_id
     and (r.reviewed_at < now() - interval '30 days'
          or r.updated_at < now() - interval '12 months'
          or exists (select 1 from public.admin_lifecycle_audit a
                      where a.entity_type = 'user' and a.entity_id = r.user_id and a.action = 'anonymize')
          or coalesce(public.location_is_high_risk(coalesce(v.country_id, c.country_id), v.city_id), true));
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('deleted', v_deleted);
end
$fn$;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, schedule, action, lifecycle_state)
values ('venue_status_report_purge', 'Member check retention',
  'Deletes member answers on presumed-closed venues 30 days after a decision, after 12 months otherwise, and at once in high-risk countries.',
  'system', true, '{"type":"schedule"}', '23 17 * * *',
  '{"type":"cron","jobname":"venue_status_report_purge","fn":"api_private.run_venue_status_report_purge","command":"select api_private.run_venue_status_report_purge();"}',
  'active')
on conflict (slug) do nothing;
select cron.schedule(slug, schedule, public.admin_automation_effective_command(slug, action->>'command'))
  from public.admin_automations where slug = 'venue_status_report_purge';

-- ===== 5. public entry points (invoker; the work is in api_private) =====
create function public.get_my_venue_status_report(p_venue_id uuid)
returns jsonb language sql stable set search_path = '' as $fn$ select api_private.get_my_venue_status_report(p_venue_id) $fn$;
create function public.submit_venue_status_report(p_venue_id uuid, p_answer text, p_note text default null, p_link text default null)
returns jsonb language sql volatile set search_path = '' as $fn$ select api_private.submit_venue_status_report(p_venue_id, p_answer, p_note, p_link) $fn$;
create function public.withdraw_venue_status_report(p_venue_id uuid)
returns jsonb language sql volatile set search_path = '' as $fn$ select api_private.withdraw_venue_status_report(p_venue_id) $fn$;
create function public.admin_venue_status_reports(p_venue_id uuid)
returns jsonb language sql stable set search_path = '' as $fn$ select api_private.admin_venue_status_reports(p_venue_id) $fn$;

do $grants$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname, p.proname) in (
              ('api_private','venue_status_check_open'), ('api_private','venue_status_member_ok'),
              ('api_private','decide_venue_status_reports'), ('api_private','run_venue_status_report_purge'),
              ('api_private','get_my_venue_status_report'), ('api_private','submit_venue_status_report'),
              ('api_private','withdraw_venue_status_report'), ('api_private','admin_venue_status_reports'),
              ('public','get_my_venue_status_report'), ('public','submit_venue_status_report'),
              ('public','withdraw_venue_status_report'), ('public','admin_venue_status_reports'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public','api_private')
              and p.proname in ('get_my_venue_status_report','submit_venue_status_report',
                                'withdraw_venue_status_report','admin_venue_status_reports')
  loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$grants$;

-- ===== 6. postconditions =====
do $verify$
declare
  v_role text;
begin
  foreach v_role in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(v_role, 'api_private.venue_status_reports', 'select, insert, update, delete')
       or has_table_privilege(v_role, 'api_private.venue_status_reports_current', 'select')
       or has_table_privilege(v_role, 'public.admin_review_src_venue_status_reports', 'select') then
      raise exception 'P1 failed: % can read member answers directly', v_role;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.submit_venue_status_report(uuid,text,text,text)', 'execute')
     or has_function_privilege('anon', 'public.admin_venue_status_reports(uuid)', 'execute')
     or has_function_privilege('authenticated', 'api_private.decide_venue_status_reports(uuid,text,text,text)', 'execute') then
    raise exception 'P2 failed: a member-check function is granted too widely';
  end if;
  if position('api_private.decide_venue_status_reports(' in regexp_replace(pg_get_functiondef(
       'api_private.admin_review_action(text,uuid,text,text,boolean,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3 failed: the review inbox cannot decide member checks';
  end if;
  if position('api_private.venue_status_reports x where x.user_id = p_user_id' in regexp_replace(pg_get_functiondef(
       'api_private.export_my_data(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P4 failed: member answers are missing from the data export';
  end if;
end
$verify$;
