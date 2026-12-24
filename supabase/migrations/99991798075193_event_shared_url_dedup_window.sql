-- Event shared-URL dedup: a start-date window, so the same rule can sweep past events.
--
-- 99991798063822 scanned upcoming events only. The corpus holds 84k past events, where
-- 404 event-specific ticket pages are shared by 2-4 live rows (measured 2026-12-24).
-- run_event_shared_url_dedup and event_shared_url_pairs gain p_from / p_to; the cron
-- keeps the defaults (upcoming only). History is swept by calling the function per year.
-- Review pairs are still queued only for upcoming events; past pairs are merged or left.
--
-- Different start times now also need the later start inside the earlier row's own span.
-- The 2025 window held exactly two auto pairs under the old rule, both wrong: programme
-- items on one festival page (UQFF workshops 11:00-16:00 vs concerts 20:30; Rub'Week
-- photo slots 14:00-15:00 / 15:00-17:00). Queermess Tilt 18:00-04:00 still contains
-- "Tilt #51 QUEERMESS" at 22:00.
-- The old signatures are dropped: PostgREST resolves by argument name and an overload
-- would make named calls ambiguous.

drop function if exists public.run_event_shared_url_dedup(boolean, integer);
drop function if exists api_private.run_event_shared_url_dedup(boolean, integer);
drop function if exists api_private.event_shared_url_pairs(timestamptz);

create or replace function api_private.event_shared_url_pairs(p_from timestamptz default now() - interval '1 day', p_to timestamptz default null)
returns table(a_id uuid, b_id uuid, class text, url_key text)
language sql stable set search_path = '' as $$
  with ev as materialized (
    select e.id, e.title, e.start_date, e.end_date, e.city_id, lower(btrim(e.city)) city, e.venue_id,
           regexp_replace(lower(coalesce(e.venue_name, '')), '[^a-z0-9]', '', 'g') vn,
           api_private.event_title_fingerprint(e.title) fp, e.ticket_url, e.website
      from public.events e
     where e.duplicate_of_id is null and e.start_date >= p_from
       and (p_to is null or e.start_date < p_to)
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
           -- the later start falls inside the earlier row's own span (a party and its late part)
           case when a.start_date < b.start_date then b.start_date < a.end_date
                else a.start_date < b.end_date end later_inside,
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
                         or (coalesce(later_inside, false)
                             and fp <> '' and bfp <> '' and fp <> bfp
                             and position(fp in bfp) = 0 and position(bfp in fp) = 0))
                 then 'auto'
               when k is null and same_start and coalesce(venue_same, false) and fp <> bfp
                 then 'review'
             end class
        from cand
    ) c
   where class is not null
$$;
revoke all on function api_private.event_shared_url_pairs(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function api_private.run_event_shared_url_dedup(p_dry_run boolean default true, p_merge_cap integer default 50,
  p_from timestamptz default now() - interval '1 day', p_to timestamptz default null)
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
      from api_private.event_shared_url_pairs(p_from, p_to) p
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
revoke all on function api_private.run_event_shared_url_dedup(boolean, integer, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.run_event_shared_url_dedup(p_dry_run boolean default true, p_merge_cap integer default 50,
  p_from timestamptz default now() - interval '1 day', p_to timestamptz default null)
returns jsonb language sql set search_path = '' as $$
  select api_private.run_event_shared_url_dedup(p_dry_run => $1, p_merge_cap => $2, p_from => $3, p_to => $4)
$$;
revoke all on function public.run_event_shared_url_dedup(boolean, integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.run_event_shared_url_dedup(boolean, integer, timestamptz, timestamptz) to service_role;

do $verify$
begin
  if to_regprocedure('public.run_event_shared_url_dedup(boolean, integer, timestamptz, timestamptz)') is null
     or to_regprocedure('public.run_event_shared_url_dedup(boolean, integer)') is not null then
    raise exception 'P1 failed: run_event_shared_url_dedup signature';
  end if;
  if has_function_privilege('anon', 'public.run_event_shared_url_dedup(boolean, integer, timestamptz, timestamptz)', 'execute') then
    raise exception 'P2 failed: anon can run the dedup';
  end if;
end $verify$;
