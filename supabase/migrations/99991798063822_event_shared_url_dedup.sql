-- Event dedup: one event listed by several sources under different titles.
--
-- Every event dedup path keys on the title: run_dedup_truth_sweep pairs identical
-- despaced titles, run_event_title_variant_dedup pairs titles one spelling apart at the
-- same instant. On 2026-12-23 two Zürich Christmas events were each live three times:
--   "Queermess Tilt" / "Queermess Tilt: alternative Weihnachtsfeier" / "Tilt #51 QUEERMESS"
--   "BOYAHKASHA! QUEER CHRISTMAS" / "Boyahkasha X-Mas" / "BOYAHKASHA! HOLY QUEERMAS"
-- What the copies share is the ticket page: all three Queermess rows carry the same
-- petzi.ch event URL, all three Boyahkasha rows the same eventfrog event id (under three
-- different slugs) in ticket_url, website or event_sources.source_url.
--
-- A shared URL alone is not enough. Measured over upcoming events, 248 same-day
-- same-city pairs share a URL; the wrong ones were aggregator day pages
-- (outxout.com/...20270209), umbrella pages (gaydays.com/afterdark, a Midsumma carnival
-- page also linked by its Dog Show), one cinema booking id on two films, one page for
-- three showtimes of "Love Out Loud", and a pride site linking the march and the festival.
-- "Same instant + same venue + one shared rare title word" alone is wrong about a third of
-- the time (Britney night vs Gaga night, GayDays Expo vs GayDays After Dark).
--
-- AUTO (merged every 30 minutes, reversible): all of
--   1. a shared event-specific URL key (see event_url_key) held by 2-4 live events that all
--      start within 12 hours of each other;
--   2. same city (city_id, else city text);
--   3. venues not disagreeing (different venue_id, or - unless both rows link the same
--      venue - two names neither containing the other: "Palais Mascotte" / "Mascotte Club");
--   4. a shared title word (>= 4 letters) that occurs in at most 40 upcoming titles;
--   5. starts within 12 hours, and when the starts differ the titles are neither equal
--      (showtimes) nor one inside the other (sub-events).
-- REVIEW (dedup_review_queue, upcoming only): no shared URL, but same instant, same city,
--   same venue and a shared rare title word.

create or replace function api_private.event_url_key(p_url text)
returns text language sql immutable parallel safe set search_path = '' as $$
  with n as (
    select rtrim(regexp_replace(lower(split_part(split_part(btrim(coalesce(p_url, '')), '?', 1), '#', 1)),
                                '^https?://(www\.)?', ''), '/') nu
  ), p as (
    select nu, substring(nu from '[-/_](\d{5,})(?:\.html?)?$') id,
           substr(nu, position('/' in nu) + 1) path
      from n where position('/' in nu) > 0
  )
  select case
           when id is not null then
             case when id ~ '^20\d{6}$' then null else split_part(nu, '/', 1) || '#' || id end
           when length(path) <= 3 then null
           else nu
         end
    from p
$$;

create or replace function api_private.event_shared_url_pairs(p_from timestamptz default now() - interval '1 day')
returns table(a_id uuid, b_id uuid, class text, url_key text)
language sql stable set search_path = '' as $$
  with ev as materialized (
    select e.id, e.title, e.start_date, e.city_id, lower(btrim(e.city)) city, e.venue_id,
           regexp_replace(lower(coalesce(e.venue_name, '')), '[^a-z0-9]', '', 'g') vn,
           api_private.event_title_fingerprint(e.title) fp, e.ticket_url, e.website
      from public.events e
     where e.duplicate_of_id is null and e.start_date >= p_from
  ), urls as (
    select id, ticket_url u from ev where ticket_url is not null
    union all select id, website from ev where website is not null
    union all select s.event_id, s.source_url from public.event_sources s join ev on ev.id = s.event_id
     where s.source_url is not null
  ), k as materialized (
    select distinct id, api_private.event_url_key(u) k from urls where api_private.event_url_key(u) is not null
  ), kgood as materialized (
    select k.k from k join ev using (id)
     group by k.k
    having count(distinct k.id) between 2 and 4
       and max(ev.start_date) - min(ev.start_date) <= interval '12 hours'
  ), url_pairs as materialized (
    select least(a.id, b.id) a_id, greatest(a.id, b.id) b_id, min(a.k) k
      from k a join kgood g on g.k = a.k join k b on b.k = a.k and b.id <> a.id
     group by 1, 2
  ), tok as materialized (
    select distinct ev.id, t from ev, regexp_split_to_table(lower(ev.title), '[^[:alnum:]]+') t
     where length(t) >= 4 and t !~ '^[0-9]+$'
  ), rtok as materialized (
    select tok.id, tok.t from tok join (select t from tok group by t having count(*) <= 40) r using (t)
  ), pairs as (
    -- auto candidates: a shared URL key
    select up.a_id, up.b_id, up.k from url_pairs up
    union all
    -- review candidates: same instant, no shared URL key
    select a.id, b.id, null::text from ev a join ev b on b.start_date = a.start_date and b.id > a.id
     where not exists (select 1 from url_pairs up where up.a_id = a.id and up.b_id = b.id)
  ), cand as (
    select p.a_id, p.b_id, p.k,
           a.start_date = b.start_date same_start, a.fp, b.fp bfp,
           (a.venue_id = b.venue_id
             or (a.vn <> '' and b.vn <> '' and (position(a.vn in b.vn) > 0 or position(b.vn in a.vn) > 0))) venue_same
      from pairs p
      join ev a on a.id = p.a_id
      join ev b on b.id = p.b_id
     where abs(extract(epoch from a.start_date - b.start_date)) <= 43200
       and (coalesce(a.city_id = b.city_id, false) or a.city = b.city)
       and not coalesce(a.venue_id <> b.venue_id, false)
       -- two venue names disagree only when the rows are not linked to the same venue
       and not (not coalesce(a.venue_id = b.venue_id, false)
                and a.vn <> '' and b.vn <> '' and position(a.vn in b.vn) = 0 and position(b.vn in a.vn) = 0)
       and exists (select 1 from rtok x join rtok y on y.t = x.t where x.id = p.a_id and y.id = p.b_id)
  )
  select a_id, b_id, class, k
    from (
      select a_id, b_id, k,
             case
               when k is not null
                    and (same_start
                         or (fp <> '' and bfp <> '' and fp <> bfp
                             and position(fp in bfp) = 0 and position(bfp in fp) = 0))
                 then 'auto'
               when k is null and same_start and coalesce(venue_same, false) and fp <> bfp
                 then 'review'
             end class
        from cand
    ) c
   where class is not null
$$;
revoke all on function api_private.event_shared_url_pairs(timestamptz) from public, anon, authenticated;

create or replace function api_private.run_event_shared_url_dedup(p_dry_run boolean default true, p_merge_cap integer default 50)
returns jsonb language plpgsql security definer set search_path = '' set jit = 'off' as $$
declare
  r record; v_keep uuid; v_drop uuid; v_res jsonb; v_run bigint; v_auto uuid; v_a_score int; v_b_score int;
  v_auto_pairs int := 0; v_review_pairs int := 0; v_merged int := 0; v_queued int := 0; v_blocked int := 0;
  v_chained int := 0; v_capped int := 0; v_errors int := 0; v_first_error text;
  v_sample jsonb := '[]'::jsonb;
begin
  perform public.assert_admin_or_internal();
  if not pg_try_advisory_xact_lock(hashtextextended('event-shared-url-dedup', 81213)) then
    return jsonb_build_object('skipped', 'already_running');
  end if;
  if not p_dry_run and exists (select 1 from public.admin_automations a where a.slug = 'event_shared_url_dedup' and not a.enabled) then
    return jsonb_build_object('skipped', 'paused');
  end if;
  if not p_dry_run then
    select id into v_auto from public.admin_automations where slug = 'event_shared_url_dedup';
    insert into public.admin_automation_runs (automation_id, automation_slug, status, started_at)
    values (v_auto, 'event_shared_url_dedup', 'running', clock_timestamp()) returning id into v_run;
  end if;

  for r in
    select p.a_id, p.b_id, p.class, p.url_key,
           ea.title a_title, eb.title b_title, ea.venue_name av, eb.venue_name bv, ea.venue_id avid, eb.venue_id bvid,
           ea.created_at ac, eb.created_at bc, ea.start_date a_start, eb.start_date b_start, ea.city a_city, eb.city b_city,
           (select count(*) from public.event_sources s where s.event_id = ea.id) a_src,
           (select count(*) from public.event_sources s where s.event_id = eb.id) b_src
      from api_private.event_shared_url_pairs() p
      join public.events ea on ea.id = p.a_id
      join public.events eb on eb.id = p.b_id
     order by p.class, ea.start_date
  loop
    if r.class = 'auto' then v_auto_pairs := v_auto_pairs + 1; else v_review_pairs := v_review_pairs + 1; end if;
    if exists (select 1 from public.dedup_review_queue q
                where q.entity_type = 'event' and q.status in ('rejected', 'open')
                  and least(q.keep_id, q.drop_id) = r.a_id and greatest(q.keep_id, q.drop_id) = r.b_id) then
      v_blocked := v_blocked + 1; continue;
    end if;
    -- keeper: the row linked to a venue, then the one with more sources, then the older row
    v_a_score := (r.avid is not null)::int * 1000 + least(r.a_src, 999);
    v_b_score := (r.bvid is not null)::int * 1000 + least(r.b_src, 999);
    if v_a_score > v_b_score or (v_a_score = v_b_score and r.ac <= r.bc)
    then v_keep := r.a_id; v_drop := r.b_id;
    else v_keep := r.b_id; v_drop := r.a_id; end if;
    if p_dry_run then
      if jsonb_array_length(v_sample) < 200 then
        v_sample := v_sample || jsonb_build_array(jsonb_build_object('class', r.class, 'key', r.url_key,
          'keep', case when v_keep = r.a_id then r.a_title else r.b_title end,
          'drop', case when v_drop = r.a_id then r.a_title else r.b_title end, 'start', r.a_start));
      end if;
      continue;
    end if;

    if r.class = 'review' then
      if r.a_start < now() then continue; end if;
      insert into public.dedup_review_queue (entity_type, keep_id, drop_id, cluster, confidence, reason, source)
      values ('event', v_keep, v_drop,
              jsonb_build_object(
                'keep', jsonb_build_object('id', v_keep, 'title', case when v_keep = r.a_id then r.a_title else r.b_title end,
                                           'venue_name', case when v_keep = r.a_id then r.av else r.bv end,
                                           'city', case when v_keep = r.a_id then r.a_city else r.b_city end,
                                           'start_date', case when v_keep = r.a_id then r.a_start else r.b_start end),
                'drop', jsonb_build_object('id', v_drop, 'title', case when v_drop = r.a_id then r.a_title else r.b_title end,
                                           'venue_name', case when v_drop = r.a_id then r.av else r.bv end,
                                           'city', case when v_drop = r.a_id then r.a_city else r.b_city end,
                                           'start_date', case when v_drop = r.a_id then r.a_start else r.b_start end)),
              0.80, 'event_same_venue_title_word', 'event_shared_url_dedup')
      on conflict do nothing;
      if found then v_queued := v_queued + 1; end if;
      continue;
    end if;

    if v_merged >= greatest(p_merge_cap, 0) then v_capped := v_capped + 1; continue; end if;
    -- a cluster of three merges in two passes: a row already merged away waits for the next run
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
  if p_dry_run then
    v_res := v_res || jsonb_build_object('pairs', v_sample);
  else
    update public.admin_automation_runs
       set status = 'success', finished_at = clock_timestamp(),
           items_examined = v_auto_pairs + v_review_pairs, items_changed = v_merged + v_queued,
           error = v_first_error, summary = v_res
     where id = v_run;
    update public.admin_automations set last_run_at = clock_timestamp(), last_run_status = 'success' where id = v_auto;
  end if;
  return v_res;
end $$;
revoke all on function api_private.run_event_shared_url_dedup(boolean, integer) from public, anon, authenticated;

create or replace function public.run_event_shared_url_dedup(p_dry_run boolean default true, p_merge_cap integer default 50)
returns jsonb language sql set search_path = '' as $$
  select api_private.run_event_shared_url_dedup(p_dry_run => $1, p_merge_cap => $2)
$$;
revoke all on function public.run_event_shared_url_dedup(boolean, integer) from public, anon, authenticated;
grant execute on function public.run_event_shared_url_dedup(boolean, integer) to service_role;

insert into public.admin_automations (slug, name, description, trigger, managed_by, action, conditions, enabled, schedule, auto_pause_threshold)
values ('event_shared_url_dedup', 'Event dedup: same event, shared ticket page',
        'Merges events in one city on one night that link the same event-specific ticket page and share a distinctive title word; queues same-venue same-time look-alikes for review (99991798063822).',
        '{"type":"schedule"}'::jsonb, 'system',
        jsonb_build_object('type', 'rpc', 'fn', 'run_event_shared_url_dedup', 'jobname', 'event_shared_url_dedup',
                           'command', 'set statement_timeout=''300s''; select public.run_event_shared_url_dedup(false, 50);'),
        '{}'::jsonb, true, '11,41 * * * *', 3)
on conflict (slug) do update set action = excluded.action, enabled = true, schedule = excluded.schedule;

select cron.schedule('event_shared_url_dedup', '11,41 * * * *',
  $job$set statement_timeout='300s'; select public.run_event_shared_url_dedup(false, 50);$job$);

do $verify$
declare
  t text;
  n int;
begin
  -- URL keys: an eventfrog id survives a slug change; date ids, homepages and /en are refused.
  if api_private.event_url_key('https://eventfrog.ch/de/p/partys/lgbtiq/boyahkasha-holy-queermas-zuerich-7528164373413523588.html')
       is distinct from api_private.event_url_key('https://eventfrog.ch/de/p/partys/lgbtiq/boyahkasha-queer-christmas-zuerich-7528164373413523588.html?x=1')
     or api_private.event_url_key('https://www.petzi.ch/de/events/65236-kulturraum-zentralwascherei-queermess-2026/')
       is distinct from 'petzi.ch/de/events/65236-kulturraum-zentralwascherei-queermess-2026' then
    raise exception 'P1 failed: one ticket page does not give one key';
  end if;
  t := coalesce(api_private.event_url_key('https://outxout.com/events/day/20270209'), '')
    || coalesce(api_private.event_url_key('https://zentralwaescherei.space/'), '')
    || coalesce(api_private.event_url_key('https://hkpride.net/en'), '');
  if t <> '' then raise exception 'P2 failed: a non-event URL produced key %', t; end if;

  -- The live example clusters, when present (the CI database holds no rows).
  select count(*) into n from public.events
   where slug in ('queermess-tilt', 'queermess-tilt-alternative-weihnachtsfeier', 'tilt-51-queermess',
                  'boyahkasha-queer-christmas', 'boyahkasha-x-mas-4', 'boyahkasha-holy-queermas')
     and duplicate_of_id is null;
  if n = 6 then
    -- every example row is in an auto pair (X-Mas/Holy Queermas pair through Queer Christmas)
    select count(distinct x.id) into n
      from api_private.event_shared_url_pairs() p
      cross join lateral (values (p.a_id), (p.b_id)) x(id)
      join public.events a on a.id = p.a_id join public.events b on b.id = p.b_id
     where p.class = 'auto'
       and a.slug in ('queermess-tilt', 'queermess-tilt-alternative-weihnachtsfeier', 'tilt-51-queermess',
                      'boyahkasha-queer-christmas', 'boyahkasha-x-mas-4', 'boyahkasha-holy-queermas')
       and b.slug in ('queermess-tilt', 'queermess-tilt-alternative-weihnachtsfeier', 'tilt-51-queermess',
                      'boyahkasha-queer-christmas', 'boyahkasha-x-mas-4', 'boyahkasha-holy-queermas');
    -- a warning, not an abort: live data may move before db push applies this file
    if n <> 6 then raise warning 'P3: % of the 6 example rows are in an auto pair', n; end if;
  else
    raise notice 'P3 skipped: example events absent or already merged (% live)', n;
  end if;

  if not exists (select 1 from cron.job where jobname = 'event_shared_url_dedup' and active) then
    raise exception 'P4 failed: event_shared_url_dedup cron missing';
  end if;
end $verify$;
