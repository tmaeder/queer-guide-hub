-- Nightly data invariants (automation quality, part A). Design: docs/plans/2026-12-01-automation-quality-design.md
set local lock_timeout='5s';

create table if not exists public.data_invariants (
  slug text primary key,
  entity text not null,
  risk text not null check (risk in ('high','low')),
  description text not null,
  enabled boolean not null default true,
  baseline integer not null default 0
);
create table if not exists public.data_invariant_runs (
  id bigint generated always as identity primary key,
  slug text not null references public.data_invariants(slug),
  run_at timestamptz not null default now(),
  dry_run boolean not null,
  examined integer not null,
  violations integer not null,
  repaired integer not null,
  sample jsonb not null default '[]'
);
create index if not exists data_invariant_runs_slug_at on public.data_invariant_runs(slug, run_at desc);
alter table public.data_invariants enable row level security;
alter table public.data_invariant_runs enable row level security;
revoke all on public.data_invariants, public.data_invariant_runs from anon, authenticated;

insert into public.data_invariants(slug, entity, risk, description, baseline) values
 ('venue_far_from_city','venue','high','Venue more than 50 km from its own city', 808),
 ('event_ended_still_active','event','high','Event ended (end date, else start) more than 2 days ago but still active', 0),
 ('city_cover_shared','city','low','One cover image on several cities (marked for gradual replacement)', 53),
 ('venue_cross_country_merge','venue','high','Venue merged into a venue in another country', 0),
 ('venue_country_ne_city','venue','high','Venue country differs from its city country', 0),
 ('event_end_before_start','event','high','Event end date before start date', 0),
 ('city_qid_shared','city','high','One Wikidata QID on two live cities', 0),
 ('venue_merge_chain','venue','low','Merged venue points at another merged venue', 0)
on conflict (slug) do update set description = excluded.description, risk = excluded.risk;

create or replace function api_private.run_data_invariants(p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  out jsonb := '{}'; v_ex int; v_vi int; v_rep int; v_sample jsonb;
begin
  -- venue_far_from_city: a live venue more than 50 km from its own city. Coordinates alone do
  -- not prove the link is wrong: in the prod dry run 319 of 543 candidates had an address naming
  -- their CURRENT city ("Manantiales, Guadalajara"), i.e. the city's pin is wrong, not the venue's
  -- link. So the repair re-links only when the address names the nearest same-country city
  -- (< 25 km) AND does not name the current city. Everything else is report-only (still counted).
  perform 'check:venue_far_from_city';
  drop table if exists _far;
  create temp table _far on commit drop as
    select v.id, v.city_id, v.country_id, v.latitude, v.longitude, v.address
    from public.venues v join public.cities c on c.id = v.city_id
    where v.duplicate_of_id is null and v.closed_at is null
      and v.latitude is not null and c.latitude is not null
      and public.haversine_m(v.latitude, v.longitude, c.latitude, c.longitude) > 50000;
  select count(*) into v_ex from public.venues where duplicate_of_id is null and latitude is not null;
  select count(*), coalesce(jsonb_agg(id) filter (where rn <= 10), '[]') into v_vi, v_sample
    from (select id, row_number() over () rn from _far) s;
  v_rep := 0;
  if not p_dry_run then
    with best as (
      select v.id, v.city_id old_city, nc.id new_city
      from _far v
      join public.cities oc on oc.id = v.city_id
      cross join lateral (
        select c2.id, c2.name from public.cities c2
        where c2.country_id = v.country_id and c2.duplicate_of_id is null
          and coalesce(c2.shell_status::text, 'real') not in ('ghost','merged')
          and c2.latitude between v.latitude - 0.25 and v.latitude + 0.25
          and c2.longitude between v.longitude - 0.35 and v.longitude + 0.35
          and public.haversine_m(v.latitude, v.longitude, c2.latitude, c2.longitude) < 25000
        order by public.haversine_m(v.latitude, v.longitude, c2.latitude, c2.longitude) limit 1) nc
      where public.city_name_key(coalesce(v.address, '')) like '%' || public.city_name_key(nc.name) || '%'
        and not (public.city_name_key(coalesce(v.address, '')) like '%' || public.city_name_key(oc.name) || '%')
      limit 300),
    upd as (
      update public.venues v set city_id = b.new_city, updated_at = now()
      from best b where v.id = b.id and b.new_city is not null and v.city_id = b.old_city
      returning v.id, b.old_city, b.new_city)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_far_from_city', jsonb_build_object('city_id', old_city), jsonb_build_object('city_id', new_city) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_far_from_city', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_far_from_city', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- event_ended_still_active
  perform 'check:event_ended_still_active';
  select count(*) into v_ex from public.events where duplicate_of_id is null and status = 'active';
  select count(*), coalesce(jsonb_agg(id) filter (where rn <= 10), '[]') into v_vi, v_sample from (
    select e.id, row_number() over () rn from public.events e
    where e.duplicate_of_id is null and e.status = 'active'
      and coalesce(e.end_date, e.start_date) < now() - interval '2 days') s;
  v_rep := 0;
  if not p_dry_run then
    with upd as (
      update public.events e set status = 'completed', updated_at = now()
      where e.id in (select e2.id from public.events e2 where e2.duplicate_of_id is null and e2.status = 'active'
                       and coalesce(e2.end_date, e2.start_date) < now() - interval '2 days' limit 300)
      returning e.id)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'event', id, 'invariant_event_ended_still_active', '{"status":"active"}', '{"status":"completed"}' from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('event_ended_still_active', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('event_ended_still_active', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- city_cover_shared: one cover image on several cities (mostly old country-fallback photos,
  -- e.g. one France photo on 343 cities including Paris; 2,042 cities in the prod dry run).
  -- Owner decision 2026-12-01: these are marked for the image refill
  -- (enrichment_status.city_image_backfill.shared_cover = true) and replaced gradually,
  -- never hidden. Every member of a shared group is marked, the most populous included.
  perform 'check:city_cover_shared';
  drop table if exists _shared;
  create temp table _shared on commit drop as
    select c.id, c.image_url, row_number() over (partition by c.image_url order by c.population desc nulls last, c.id) rn
    from public.cities c
    where c.duplicate_of_id is null and c.image_url is not null and not c.image_flagged
      and c.image_url in (select image_url from public.cities where duplicate_of_id is null and image_url is not null
                            and not image_flagged group by 1 having count(*) > 1);
  select count(*) into v_ex from public.cities where duplicate_of_id is null and image_url is not null;
  select count(distinct image_url), coalesce(jsonb_agg(id) filter (where rn = 2), '[]') into v_vi, v_sample from _shared;
  v_rep := 0;
  if not p_dry_run then
    with upd as (
      update public.cities c
      set enrichment_status = coalesce(c.enrichment_status, '{}') || jsonb_build_object('city_image_backfill',
            coalesce(c.enrichment_status->'city_image_backfill', '{}') || '{"shared_cover":true}'),
          updated_at = now()
      from _shared s
      where c.id = s.id and (c.enrichment_status #>> '{city_image_backfill,shared_cover}') is distinct from 'true'
      returning c.id)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'city', id, 'invariant_city_cover_shared', '{"shared_cover":null}', '{"shared_cover":true}' from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('city_cover_shared', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('city_cover_shared', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- venue_cross_country_merge (report only)
  perform 'check:venue_cross_country_merge';
  select count(*) into v_ex from public.venues where duplicate_of_id is not null;
  select count(*), coalesce(to_jsonb((array_agg(d.id))[1:10]), '[]') into v_vi, v_sample
    from public.venues d join public.venues k on k.id = d.duplicate_of_id
    where d.country_id is not null and k.country_id is not null and d.country_id <> k.country_id;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_cross_country_merge', p_dry_run, v_ex, v_vi, 0, v_sample);
  out := out || jsonb_build_object('venue_cross_country_merge', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', 0));

  -- venue_country_ne_city
  perform 'check:venue_country_ne_city';
  select count(*) into v_ex from public.venues where duplicate_of_id is null and city_id is not null;
  select count(*), coalesce(to_jsonb((array_agg(v.id))[1:10]), '[]') into v_vi, v_sample
    from public.venues v join public.cities c on c.id = v.city_id
    where v.duplicate_of_id is null and v.country_id is not null and c.country_id is not null and v.country_id <> c.country_id;
  v_rep := 0;
  if not p_dry_run and v_vi > 0 then
    with upd as (
      update public.venues v set country_id = c.country_id, updated_at = now()
      from public.cities c where c.id = v.city_id and v.duplicate_of_id is null
        and v.country_id is not null and c.country_id is not null and v.country_id <> c.country_id
      returning v.id, c.country_id)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_country_ne_city', '{}', jsonb_build_object('country_id', country_id) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_country_ne_city', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_country_ne_city', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- event_end_before_start
  perform 'check:event_end_before_start';
  select count(*) into v_ex from public.events where duplicate_of_id is null and end_date is not null;
  select count(*), coalesce(to_jsonb((array_agg(id))[1:10]), '[]') into v_vi, v_sample
    from public.events where duplicate_of_id is null and end_date < start_date;
  v_rep := 0;
  if not p_dry_run and v_vi > 0 then
    with upd as (
      update public.events set end_date = null, updated_at = now()
      where duplicate_of_id is null and end_date < start_date returning id, start_date)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'event', id, 'invariant_event_end_before_start', jsonb_build_object('start_date', start_date), '{"end_date":null}' from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('event_end_before_start', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('event_end_before_start', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- city_qid_shared (report only)
  perform 'check:city_qid_shared';
  select count(*) into v_ex from public.cities where duplicate_of_id is null and wikidata_qid is not null;
  select count(*), coalesce(to_jsonb((array_agg(wikidata_qid))[1:10]), '[]') into v_vi, v_sample from (
    select wikidata_qid from public.cities where duplicate_of_id is null and wikidata_qid is not null
    group by 1 having count(*) > 1) s;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('city_qid_shared', p_dry_run, v_ex, v_vi, 0, v_sample);
  out := out || jsonb_build_object('city_qid_shared', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', 0));

  -- venue_merge_chain
  perform 'check:venue_merge_chain';
  select count(*) into v_ex from public.venues where duplicate_of_id is not null;
  select count(*), coalesce(to_jsonb((array_agg(d.id))[1:10]), '[]') into v_vi, v_sample
    from public.venues d join public.venues k on k.id = d.duplicate_of_id where k.duplicate_of_id is not null;
  v_rep := 0;
  if not p_dry_run and v_vi > 0 then
    with recursive term as (
      select d.id, d.duplicate_of_id cur, 1 depth from public.venues d
        join public.venues k on k.id = d.duplicate_of_id where k.duplicate_of_id is not null
      union all
      select t.id, v.duplicate_of_id, t.depth + 1 from term t join public.venues v on v.id = t.cur
      where v.duplicate_of_id is not null and t.depth < 10),
    final as (select distinct on (id) id, cur from term order by id, depth desc),
    upd as (update public.venues v set duplicate_of_id = f.cur, updated_at = now()
            from final f where v.id = f.id returning v.id, f.cur)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_merge_chain', '{}', jsonb_build_object('duplicate_of_id', cur) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_merge_chain', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_merge_chain', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  return jsonb_build_object('dry_run', p_dry_run, 'checks', out);
end $fn$;

revoke all on function api_private.run_data_invariants(boolean) from public, anon, authenticated;
grant execute on function api_private.run_data_invariants(boolean) to service_role;

create or replace function public.data_invariant_signals()
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
    'probe_ok', true,
    'checks', (select count(*) from public.data_invariants where enabled),
    'last_run_at', (select max(run_at) from public.data_invariant_runs where not dry_run),
    'results', coalesce((select jsonb_object_agg(i.slug, jsonb_build_object(
        'examined', r.examined, 'violations', r.violations, 'repaired', r.repaired, 'baseline', i.baseline, 'risk', i.risk))
      from public.data_invariants i
      left join lateral (select * from public.data_invariant_runs x where x.slug = i.slug and not x.dry_run
                         order by run_at desc limit 1) r on true
      where i.enabled), '{}'));
$fn$;
revoke all on function public.data_invariant_signals() from public, anon, authenticated;
grant execute on function public.data_invariant_signals() to service_role;

insert into public.admin_automations(slug, name, managed_by, enabled, trigger, action, schedule)
values ('data_invariants', 'Nightly data invariants', 'system', true, '{"type":"schedule"}',
        '{"type":"rpc","fn":"run_data_invariants","jobname":"data_invariants"}', '40 3 * * *')
on conflict (slug) do nothing;
select cron.schedule('data_invariants', '40 3 * * *',
  'set statement_timeout = ''240s''; select api_private.run_data_invariants(false);');

do $verify$ declare r jsonb; begin
  r := api_private.run_data_invariants(true);
  if jsonb_typeof(r->'checks') <> 'object' or (select count(*) from jsonb_object_keys(r->'checks')) <> 8 then
    raise exception 'data invariants dry run did not report all 8 checks: %', r; end if;
  if has_function_privilege('authenticated', 'public.data_invariant_signals()', 'EXECUTE') then
    raise exception 'invariant signals are client-callable'; end if;
end $verify$;
