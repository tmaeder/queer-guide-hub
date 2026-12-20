-- observances_index(): serve from a cache refreshed every 30 minutes.
--
-- Why: /events starts this query with the page and renders its awareness-day
-- chips directly above the event grid once the first results are in. The
-- function took 1.7-2.8 s on prod (13 rows: observance_next_dates() runs once
-- per observance, plus a linked-event count each), so on a phone the chips
-- arrived ~0.75 s after the grid and pushed every card down 60 px (CLS 0.010
-- on every /events load). Served from a table it returns in a few ms, well
-- before the event feed.
--
-- The original function was SECURITY INVOKER so that linked_count ran under
-- the reader's RLS and an anonymous reader never counted safety-gated events
-- (99991795362017). The cache keeps that rule by storing one copy per
-- audience: compute(false) filters events exactly as the events RLS policy
-- does for anon (`NOT safety_gated`, so a NULL is hidden too), compute(true)
-- as it does for a signed-in reader. observances / observance_dates /
-- event_observances RLS are mirrored the same way (published observances,
-- linked rows on non-duplicate events).
--
-- Dates depend on current_date, so a cache row is fresh only if it was
-- computed today (UTC) and within the last 2 hours. Otherwise the function
-- computes live, exactly as before.

create table if not exists api_private.observances_index_cache (
  signed_in    boolean not null,
  ord          int     not null,
  id           uuid    not null,
  slug         text    not null,
  name         text,
  kind         text,
  tone         text,
  summary      text,
  dates        jsonb,
  starts       date,
  linked_count int,
  primary key (signed_in, ord)
);

create table if not exists api_private.observances_index_cache_state (
  signed_in    boolean     not null primary key,
  refreshed_at timestamptz not null,
  computed_on  date        not null
);

revoke all on api_private.observances_index_cache, api_private.observances_index_cache_state
  from public, anon, authenticated;

create or replace function api_private.observances_index_compute(p_signed_in boolean)
returns table (id uuid, slug text, name text, kind text, tone text, summary text,
               dates jsonb, starts date, linked_count int)
language sql stable security definer set search_path to 'public' as $fn$
  select o.id, o.slug, o.name, o.kind, o.tone, o.summary,
         d.dates, d.starts,
         (select count(*)::int
            from public.event_observances eo
            join public.events e on e.id = eo.event_id
           where eo.observance_id = o.id and eo.status = 'linked'
             and e.duplicate_of_id is null
             and (e.safety_gated is false or p_signed_in)
             and e.start_date::date between d.starts - o.window_days_before
                                         and d.ends + o.window_days_after) as linked_count
  from public.observances o
  cross join lateral (
    select jsonb_agg(jsonb_build_object('country_id', x.country_id, 'country_name', x.country_name,
                                        'starts', x.starts, 'ends', x.ends)
                     order by x.country_id nulls first, x.country_name) as dates,
           min(x.starts) as starts, max(x.ends) as ends
    from public.observance_next_dates(o.id) x
  ) d
  where o.status = 'published'
  order by d.starts, o.name
$fn$;

revoke all on function api_private.observances_index_compute(boolean) from public, anon, authenticated;

create or replace function api_private.refresh_observances_index_cache()
returns jsonb
language plpgsql security definer set search_path to '' as $fn$
declare
  v_signed boolean;
  v_rows int;
  v_out jsonb := '{}'::jsonb;
begin
  foreach v_signed in array array[false, true] loop
    delete from api_private.observances_index_cache where signed_in = v_signed;
    insert into api_private.observances_index_cache
      (signed_in, ord, id, slug, name, kind, tone, summary, dates, starts, linked_count)
    select v_signed, (row_number() over ())::int, c.id, c.slug, c.name, c.kind, c.tone, c.summary,
           c.dates, c.starts, c.linked_count
      from api_private.observances_index_compute(v_signed) c;
    get diagnostics v_rows = row_count;
    insert into api_private.observances_index_cache_state (signed_in, refreshed_at, computed_on)
    values (v_signed, now(), current_date)
    on conflict (signed_in) do update
      set refreshed_at = excluded.refreshed_at, computed_on = excluded.computed_on;
    v_out := v_out || jsonb_build_object(case when v_signed then 'signed_in' else 'anon' end, v_rows);
  end loop;
  return v_out;
end
$fn$;

revoke all on function api_private.refresh_observances_index_cache() from public, anon, authenticated;

-- Same signature and columns as before, so PostgREST callers are unchanged.
create or replace function public.observances_index()
returns table (id uuid, slug text, name text, kind text, tone text, summary text,
               dates jsonb, starts date, linked_count int)
language plpgsql stable security definer set search_path to '' as $fn$
declare
  v_signed boolean := auth.uid() is not null;
  v_fresh boolean;
begin
  select s.refreshed_at > now() - interval '2 hours' and s.computed_on = current_date
    into v_fresh
    from api_private.observances_index_cache_state s
   where s.signed_in = v_signed;

  if coalesce(v_fresh, false) then
    return query
      select c.id, c.slug, c.name, c.kind, c.tone, c.summary, c.dates, c.starts, c.linked_count
        from api_private.observances_index_cache c
       where c.signed_in = v_signed
       order by c.ord;
  else
    return query
      select c.id, c.slug, c.name, c.kind, c.tone, c.summary, c.dates, c.starts, c.linked_count
        from api_private.observances_index_compute(v_signed) c;
  end if;
end
$fn$;

grant execute on function public.observances_index() to anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('observances_index_cache', 'Awareness-day index cache',
  'Recomputes observances_index() for anonymous and signed-in readers so /events and /days read it from a table (99991797802235).',
  'system', true, '{"type":"schedule"}', '[]',
  jsonb_build_object('type', 'cron', 'fn', 'api_private.refresh_observances_index_cache',
    'command', 'set statement_timeout=''120s''; select api_private.refresh_observances_index_cache();',
    'jobname', 'observances_index_cache'),
  '13,43 * * * *')
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'observances_index_cache') then
    perform cron.schedule('observances_index_cache', '13,43 * * * *',
      $cmd$set statement_timeout='120s'; select api_private.refresh_observances_index_cache();$cmd$);
  end if;
end
$cron$;

-- Fill the cache now, so the first reads after deploy are already fast.
select api_private.refresh_observances_index_cache();

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'observances_index_cache' and active) then
    raise exception 'observances_index_cache cron is not scheduled';
  end if;
  if has_function_privilege('anon', 'api_private.refresh_observances_index_cache()', 'execute')
     or has_function_privilege('anon', 'api_private.observances_index_compute(boolean)', 'execute') then
    raise exception 'observances cache maintenance functions must not be callable by anon';
  end if;
  if not has_function_privilege('anon', 'public.observances_index()', 'execute') then
    raise exception 'observances_index() must stay callable by anon';
  end if;
  -- The cache must agree with a live computation for both audiences.
  if exists (
    (select id, slug, starts, linked_count from api_private.observances_index_compute(false)
     except
     select id, slug, starts, linked_count from api_private.observances_index_cache where not signed_in)
    union all
    (select id, slug, starts, linked_count from api_private.observances_index_compute(true)
     except
     select id, slug, starts, linked_count from api_private.observances_index_cache where signed_in)
  ) then
    raise exception 'observances_index cache disagrees with a live computation';
  end if;
end
$verify$;
