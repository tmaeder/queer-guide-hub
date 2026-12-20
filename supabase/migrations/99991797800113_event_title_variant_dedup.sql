-- Event dedup: one event listed twice under two spellings of its title.
--
-- The event sweep (run_dedup_truth_sweep) only pairs events whose titles are
-- identical once spaces are removed, so "FUEL w/ Myxzlplix!" / "FUEL with Myxzlplix",
-- "Cologne Fetish Pride 2027" / "Cologne Fetish Pride" and "Khur Pride: After Party" /
-- "Khur Pride 2026 - Afterparty" were never candidates. On 2026-12-20 a scan of every
-- live event (same city, identical start instant) found 89 such pairs; 48 were read
-- by hand as one event and merged (reversible, audit schema 1). The rest are
-- different events that look alike, and they shaped the rule:
--   * different venues: "Saturday Night House Party" (Club Cafe) vs "... Dance Party"
--     (Dani's), two Drag Bingo nights at different bars;
--   * numbers differ: opening-hours rows "Ouvert 18h-1h" vs "Ouvert 18h-2h";
--   * sub-events and separate series at one venue: "Worldfetish Show Contest" vs
--     "... Contest Dinner", "Quinky-Stammtisch" vs "Queerer Quinky-Stammtisch",
--     "Journee bears" vs "Journee BearX" (one letter apart, still different).
--
-- So two tiers, both requiring: same city, identical start instant, the numbers in the
-- titles equal, and the venues not disagreeing (different venue_id, or two non-empty
-- venue names where neither contains the other).
--   AUTO   (merged daily): the title fingerprint is equal - the titles differ only in
--          case, punctuation, spacing, "w/" vs "with", or a year.
--   REVIEW (dedup_review_queue, upcoming events only): fingerprints one edit apart, or
--          one contains the other (both >= 8 chars). These include real duplicates
--          ("Bear Festival Milano/Milan", "Trivia Night at Atlanta Eagle/Trivia Night")
--          and the sub-event cases above, so a person decides.
-- Only new events are scanned each day (created in the last 3 days, against all
-- events); the full-corpus scan takes ~160 s on this instance.

create or replace function api_private.event_title_fingerprint(p_title text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(
           regexp_replace(
             regexp_replace(lower(coalesce(p_title, '')), '\mw/', 'with ', 'g'),
             '\m(19|20)\d\d\M', '', 'g'),
           '[^a-z0-9]', '', 'g')
$$;

-- Classifies one pair of event rows (as jsonb: title, venue_id, venue_name). Returns
-- 'auto', 'review' or null. City and start instant are the caller's join keys.
create or replace function api_private.event_title_variant_class(a jsonb, b jsonb)
returns text language plpgsql immutable set search_path = '' as $$
declare
  fa text := api_private.event_title_fingerprint(a->>'title');
  fb text := api_private.event_title_fingerprint(b->>'title');
  va text := regexp_replace(lower(coalesce(a->>'venue_name', '')), '[^a-z0-9]', '', 'g');
  vb text := regexp_replace(lower(coalesce(b->>'venue_name', '')), '[^a-z0-9]', '', 'g');
  n int := least(length(fa), length(fb));
begin
  if n < 6 then return null; end if;
  if regexp_replace(fa, '[^0-9]', '', 'g') <> regexp_replace(fb, '[^0-9]', '', 'g') then return null; end if;
  if nullif(a->>'venue_id', '') is not null and nullif(b->>'venue_id', '') is not null
     and a->>'venue_id' <> b->>'venue_id' then return null; end if;
  if va <> '' and vb <> '' and position(va in vb) = 0 and position(vb in va) = 0 then return null; end if;
  if fa = fb then return 'auto'; end if;
  if n >= 8 and (extensions.levenshtein(fa, fb) <= 1 or position(fa in fb) > 0 or position(fb in fa) > 0) then
    return 'review';
  end if;
  return null;
end $$;

create or replace function api_private.event_title_variant_pairs(p_lookback interval default interval '3 days')
returns table (a_id uuid, b_id uuid, class text)
language sql stable set search_path = '' as $$
  with anchors as materialized (
    select e.id, e.title, e.city_id, e.start_date, e.venue_id, e.venue_name
      from public.events e
     where e.duplicate_of_id is null and e.city_id is not null and e.start_date is not null
       and (p_lookback is null or e.created_at > now() - p_lookback)
  ), cand as (
    select least(a.id, b.id) a_id, greatest(a.id, b.id) b_id,
           api_private.event_title_variant_class(
             jsonb_build_object('title', a.title, 'venue_id', a.venue_id, 'venue_name', a.venue_name),
             jsonb_build_object('title', b.title, 'venue_id', b.venue_id, 'venue_name', b.venue_name)) class
      from anchors a
      join public.events b
        on b.city_id = a.city_id and b.start_date = a.start_date and b.id <> a.id and b.duplicate_of_id is null
     where regexp_replace(lower(a.title), '[^[:alnum:]]', '', 'g')
           <> regexp_replace(lower(b.title), '[^[:alnum:]]', '', 'g')
  )
  select distinct a_id, b_id, class from cand where class is not null
$$;

create or replace function api_private.run_event_title_variant_dedup(p_dry_run boolean default true, p_merge_cap integer default 50,
                                                                     p_lookback interval default interval '3 days')
returns jsonb language plpgsql security definer set search_path = '' set jit = 'off' as $$
declare
  r record; v_keep uuid; v_drop uuid; v_res jsonb; v_run bigint; v_auto uuid;
  v_auto_pairs int := 0; v_review_pairs int := 0; v_merged int := 0; v_queued int := 0; v_blocked int := 0;
  v_chained int := 0; v_capped int := 0; v_errors int := 0; v_first_error text;
begin
  perform public.assert_admin_or_internal();
  if not pg_try_advisory_xact_lock(hashtextextended('event-title-variant-dedup', 81212)) then
    return jsonb_build_object('skipped', 'already_running');
  end if;
  if not p_dry_run and exists (select 1 from public.admin_automations a where a.slug = 'event_title_variant_dedup' and not a.enabled) then
    return jsonb_build_object('skipped', 'paused');
  end if;
  if not p_dry_run then
    select id into v_auto from public.admin_automations where slug = 'event_title_variant_dedup';
    insert into public.admin_automation_runs (automation_id, automation_slug, status, started_at)
    values (v_auto, 'event_title_variant_dedup', 'running', clock_timestamp()) returning id into v_run;
  end if;

  for r in
    select p.a_id, p.b_id, p.class, ea.title a_title, eb.title b_title, ea.venue_name av, eb.venue_name bv,
           ea.created_at ac, eb.created_at bc, ea.start_date, ea.city a_city, eb.city b_city
      from api_private.event_title_variant_pairs(p_lookback) p
      join public.events ea on ea.id = p.a_id
      join public.events eb on eb.id = p.b_id
  loop
    if r.class = 'auto' then v_auto_pairs := v_auto_pairs + 1; else v_review_pairs := v_review_pairs + 1; end if;
    -- A pair a person already decided is never re-merged or re-queued.
    if exists (select 1 from public.dedup_review_queue q
                where q.entity_type = 'event' and q.status in ('rejected', 'open')
                  and least(q.keep_id, q.drop_id) = r.a_id and greatest(q.keep_id, q.drop_id) = r.b_id) then
      v_blocked := v_blocked + 1; continue;
    end if;
    -- keeper: the row that names its venue, then the older row
    if (coalesce(r.av, '') <> '' and coalesce(r.bv, '') = '')
       or ((coalesce(r.av, '') <> '') = (coalesce(r.bv, '') <> '') and r.ac <= r.bc)
    then v_keep := r.a_id; v_drop := r.b_id;
    else v_keep := r.b_id; v_drop := r.a_id; end if;
    if p_dry_run then continue; end if;

    if r.class = 'review' then
      if r.start_date < now() then continue; end if;
      insert into public.dedup_review_queue (entity_type, keep_id, drop_id, cluster, confidence, reason, source)
      values ('event', v_keep, v_drop,
              jsonb_build_object(
                'keep', jsonb_build_object('id', v_keep, 'title', case when v_keep = r.a_id then r.a_title else r.b_title end,
                                           'venue_name', case when v_keep = r.a_id then r.av else r.bv end,
                                           'city', case when v_keep = r.a_id then r.a_city else r.b_city end, 'start_date', r.start_date),
                'drop', jsonb_build_object('id', v_drop, 'title', case when v_drop = r.a_id then r.a_title else r.b_title end,
                                           'venue_name', case when v_drop = r.a_id then r.av else r.bv end,
                                           'city', case when v_drop = r.a_id then r.a_city else r.b_city end, 'start_date', r.start_date)),
              0.80, 'event_title_variant', 'event_title_variant_dedup')
      on conflict do nothing;
      if found then v_queued := v_queued + 1; end if;
      continue;
    end if;

    if v_merged >= greatest(p_merge_cap, 0) then v_capped := v_capped + 1; continue; end if;
    if exists (select 1 from public.events where id in (v_keep, v_drop) and duplicate_of_id is not null) then
      v_chained := v_chained + 1; continue;
    end if;
    begin
      perform public.merge_entities(p_type => 'event', p_keep_id => v_keep, p_drop_id => v_drop);
      v_merged := v_merged + 1;
      update public.dedup_review_queue set status = 'superseded', reviewed_at = now()
       where status = 'open' and entity_type = 'event' and (keep_id = v_drop or drop_id = v_drop);
    exception when others then
      -- e.g. the umbrella/programme-child guard in _event_merge_core
      v_errors := v_errors + 1;
      if v_first_error is null then v_first_error := left(sqlerrm, 300); end if;
    end;
  end loop;

  v_res := jsonb_build_object('dry_run', p_dry_run, 'auto_pairs', v_auto_pairs, 'review_pairs', v_review_pairs,
    'merged', v_merged, 'queued', v_queued, 'blocked_decided', v_blocked, 'chain_skipped', v_chained,
    'capped', v_capped, 'errors', v_errors, 'first_error', v_first_error);
  if not p_dry_run then
    update public.admin_automation_runs
       set status = 'success', finished_at = clock_timestamp(),
           items_examined = v_auto_pairs + v_review_pairs, items_changed = v_merged + v_queued,
           error = v_first_error, summary = v_res
     where id = v_run;
    update public.admin_automations set last_run_at = clock_timestamp(), last_run_status = 'success' where id = v_auto;
  end if;
  return v_res;
end $$;
revoke all on function api_private.run_event_title_variant_dedup(boolean, integer, interval) from public, anon, authenticated;

create or replace function public.run_event_title_variant_dedup(p_dry_run boolean default true, p_merge_cap integer default 50)
returns jsonb language sql set search_path = '' as $$
  select api_private.run_event_title_variant_dedup(p_dry_run => $1, p_merge_cap => $2)
$$;
revoke all on function public.run_event_title_variant_dedup(boolean, integer) from public, anon, authenticated;
grant execute on function public.run_event_title_variant_dedup(boolean, integer) to service_role;

insert into public.admin_automations (slug, name, description, trigger, managed_by, action, conditions, enabled, schedule, auto_pause_threshold)
values ('event_title_variant_dedup', 'Event dedup: same event, title spelled differently',
        'Merges events in one city at one start time whose titles differ only in punctuation, "w/" vs "with" or a year; queues near-matches for review (99991797800113).',
        '{"type":"schedule"}'::jsonb, 'system',
        jsonb_build_object('type', 'rpc', 'fn', 'run_event_title_variant_dedup', 'jobname', 'event_title_variant_dedup',
                           'command', 'set statement_timeout=''300s''; select public.run_event_title_variant_dedup(false, 50);'),
        '{}'::jsonb, true, '17 6 * * *', 3)
on conflict (slug) do update set action = excluded.action, enabled = true, schedule = excluded.schedule;

select cron.schedule('event_title_variant_dedup', '17 6 * * *',
  $job$set statement_timeout='300s'; select public.run_event_title_variant_dedup(false, 50);$job$);

do $verify$
declare
  t text;
begin
  -- AUTO: punctuation, w/ vs with, a year.
  if api_private.event_title_variant_class('{"title":"FUEL w/ Myxzlplix!","venue_name":"Rich''s"}', '{"title":"FUEL with Myxzlplix"}') is distinct from 'auto'
     or api_private.event_title_variant_class('{"title":"Cologne Fetish Pride 2027"}', '{"title":"Cologne Fetish Pride","venue_name":"Cologne"}') is distinct from 'auto'
     or api_private.event_title_variant_class('{"title":"Khur Pride: After Party","venue_name":"Postremise"}', '{"title":"Khur Pride 2026 – Afterparty","venue_name":"Postremise"}') is distinct from 'auto' then
    raise exception 'P1 failed: an obvious spelling variant is not auto';
  end if;
  -- REVIEW: one edit / containment.
  if api_private.event_title_variant_class('{"title":"Bear Festival Milano"}', '{"title":"Bear Festival Milan","venue_name":"Company Club"}') is distinct from 'review'
     or api_private.event_title_variant_class('{"title":"Worldfetish Show Contest Dinner","venue_name":"Main Stage, Waagnatie"}', '{"title":"Worldfetish Show Contest","venue_name":"Main Stage, Waagnatie"}') is distinct from 'review' then
    raise exception 'P2 failed: a near-match is not routed to review';
  end if;
  -- NEVER: different venues, different numbers, too short.
  t := api_private.event_title_variant_class('{"title":"Saturday Night Dance Party","venue_name":"Club Cafe"}', '{"title":"Saturday Night Dance Party!","venue_name":"Dani''s Queer Bar"}');
  if t is not null then raise exception 'P3 failed: different venues classified %', t; end if;
  t := api_private.event_title_variant_class('{"title":"Ouvert 18h-1h","venue_name":"Speechless Bar"}', '{"title":"Ouvert 18h-2h","venue_name":"Speechless Bar"}');
  if t is not null then raise exception 'P4 failed: different numbers classified %', t; end if;
  t := api_private.event_title_variant_class('{"title":"New Year 2025","venue_name":"Flash club"}', '{"title":"New year","venue_name":"Stammbar"}');
  if t is not null then raise exception 'P5 failed: same title at two venues classified %', t; end if;
  if not exists (select 1 from cron.job where jobname = 'event_title_variant_dedup' and active) then
    raise exception 'P6 failed: event_title_variant_dedup cron missing';
  end if;
end $verify$;
