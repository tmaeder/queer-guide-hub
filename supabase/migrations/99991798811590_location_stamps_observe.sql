-- Location stamps, phase 1: a person confirms a location's basic data; nothing is blocked.
--
-- A stamp says "a person checked these values on this date". It covers one field group:
--   identity  name, category
--   place     address, postal code, city, country, coordinates
--   contact   phone, email, website, instagram
--   status    open / closed
-- An empty field is a checked value too ("has no phone").
--
-- This phase only RECORDS what a later write lock would have stopped, so the lock can be
-- judged on real imports first. location_stamp_attempts holds one row per venue, field,
-- value and writer with a counter, so a nightly job repeating itself does not grow it.
--
-- Why not venues.verified: it is one flag for the whole row, set on rows nobody has a
-- record for, and it does not say which values were checked.
--
-- Safety: where a venue is safety_gated, the exact address is deliberately not stored
-- anywhere. A stamp there keeps city and country only, and a venue that becomes gated
-- later loses the precise values from its stamps and attempts in the same statement.
--
-- Privacy: both tables live in api_private with no grant to any API role. The functions
-- below are the only way in and need a signed-in admin, moderator or editor.
set local lock_timeout = '5s';

-- ===== 1. storage =====
create table api_private.location_stamps (
  venue_id    uuid not null references public.venues(id) on delete cascade,
  stamp_group text not null check (stamp_group in ('identity','place','contact','status')),
  values      jsonb not null check (jsonb_typeof(values) = 'object'),
  method      text not null check (method in ('website','phone','email','on_site','other')),
  note        text check (char_length(note) <= 500),
  source_url  text check (char_length(source_url) <= 500 and source_url ~ '^https?://[^[:space:]]+$'),
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz not null default now(),
  primary key (venue_id, stamp_group)
);
create table api_private.location_stamp_attempts (
  id            bigint generated always as identity primary key,
  venue_id      uuid not null references public.venues(id) on delete cascade,
  stamp_group   text not null,
  field         text not null,
  stamped_value jsonb,
  attempted_value jsonb,
  attempted_key text not null,
  by_person     boolean not null,
  writer        text not null,
  hits          integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  -- Set when a person later stamps this value: the lock would have been wrong.
  accepted_at   timestamptz,
  unique (venue_id, field, attempted_key, writer)
);
create index location_stamp_attempts_recent on api_private.location_stamp_attempts (last_seen_at desc);
alter table api_private.location_stamps enable row level security;
alter table api_private.location_stamp_attempts enable row level security;
revoke all on api_private.location_stamps, api_private.location_stamp_attempts
  from public, anon, authenticated, service_role;

comment on table api_private.location_stamps is
  'Which basic data of a venue a person has confirmed, per field group. Never exposes verified_by publicly. Gated venues: no precise address.';
comment on table api_private.location_stamp_attempts is
  'Writes that would have changed a stamped value. Recorded, not blocked (phase 1).';

-- ===== 2. values and comparison =====
create function api_private.location_stamp_values(p_venue jsonb, p_group text)
returns jsonb language sql immutable set search_path = '' as $fn$
  select coalesce(jsonb_object_agg(f, coalesce(p_venue -> f, 'null'::jsonb)), '{}'::jsonb)
    from unnest(case p_group
      when 'identity' then array['name','category']
      when 'place' then case when coalesce((p_venue ->> 'safety_gated')::boolean, true)
        then array['city_id','country_id']
        else array['address','postal_code','city_id','country_id','latitude','longitude'] end
      when 'contact' then array['phone','email','website','instagram']
      when 'status' then array['closure_status']
    end) f
$fn$;

-- The same fact written differently is not a change: spacing and case, phone
-- punctuation, http/https/www, a merged city, a pin moved by under ~30 m.
create function api_private.location_stamp_key(p_field text, p_value jsonb)
returns text language sql stable set search_path = '' as $fn$
  with v as (select nullif(btrim(p_value #>> '{}'), '') as t)
  select case
    when t is null then null
    when p_field = 'phone' then nullif(regexp_replace(t, '[^0-9]', '', 'g'), '')
    when p_field = 'website' then regexp_replace(regexp_replace(lower(t), '^https?://(www\.)?', ''), '/+$', '')
    when p_field = 'instagram' then regexp_replace(regexp_replace(lower(t), '^(https?://)?(www\.)?instagram\.com/|^@', ''), '/+$', '')
    when p_field = 'city_id' then coalesce((select coalesce(c.duplicate_of_id, c.id)::text from public.cities c where c.id = t::uuid), t)
    else lower(regexp_replace(t, '[[:space:]]+', ' ', 'g'))
  end from v
$fn$;

create function api_private.location_stamp_same(p_field text, p_a jsonb, p_b jsonb)
returns boolean language sql stable set search_path = '' as $fn$
  select case
    when p_field in ('latitude','longitude') and jsonb_typeof(p_a) = 'number' and jsonb_typeof(p_b) = 'number'
      then abs((p_a #>> '{}')::numeric - (p_b #>> '{}')::numeric) <= 0.0003
    else api_private.location_stamp_key(p_field, p_a) is not distinct from api_private.location_stamp_key(p_field, p_b)
  end
$fn$;

-- ===== 3. observe =====
create function api_private.observe_location_stamp()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare
  v_old jsonb;
  v_new jsonb;
  v_context text;
  v_writer text;
  r record;
begin
  if not exists (select 1 from api_private.location_stamps s where s.venue_id = new.id) then
    return null;
  end if;

  -- Outside the handler below: failing to remove a precise address must fail the write.
  if new.safety_gated and not old.safety_gated then
    update api_private.location_stamps s
       set values = case when s.stamp_group = 'place' then s.values - array['address','postal_code','latitude','longitude'] else s.values end,
           note = null
     where s.venue_id = new.id;
    delete from api_private.location_stamp_attempts a where a.venue_id = new.id and a.stamp_group = 'place';
  end if;

  -- Recording must never stop an import.
  begin
    get diagnostics v_context = pg_context;
    -- The outermost function is the job or form that wrote; the first one is this trigger.
    select m[1] into v_writer
      from regexp_matches(v_context, 'function ([a-zA-Z_][a-zA-Z0-9_.]*)\(', 'g') with ordinality as x(m, n)
     where m[1] not like '%observe_location_stamp' order by n desc limit 1;
    v_writer := coalesce(v_writer, nullif(split_part(current_setting('app.actor', true), ':', 1), ''),
                         nullif(nullif(current_setting('role', true), 'none'), ''), 'direct');
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);

    for r in
      select s.stamp_group, e.key as field, e.value as stamped, v_new -> e.key as attempted
        from api_private.location_stamps s cross join lateral jsonb_each(s.values) e
       where s.venue_id = new.id
         and v_new -> e.key is distinct from v_old -> e.key
         and not api_private.location_stamp_same(e.key, e.value, v_new -> e.key)
      union all
      select 'identity', 'duplicate_of_id', 'null'::jsonb, to_jsonb(new.duplicate_of_id)
       where new.duplicate_of_id is not null and old.duplicate_of_id is null
    loop
      insert into api_private.location_stamp_attempts
        (venue_id, stamp_group, field, stamped_value, attempted_value, attempted_key, by_person, writer)
      values (new.id, r.stamp_group, r.field, r.stamped, r.attempted,
              md5(coalesce(api_private.location_stamp_key(r.field, r.attempted), '')), auth.uid() is not null, v_writer)
      on conflict (venue_id, field, attempted_key, writer) do update
        set hits = location_stamp_attempts.hits + 1, last_seen_at = now(),
            stamped_value = excluded.stamped_value, accepted_at = null;
    end loop;
  exception when others then
    raise warning 'observe_location_stamp(%): %', new.id, sqlerrm;
  end;
  return null;
end
$fn$;

-- ===== 4. staff functions =====
create function api_private.assert_location_stamp_staff()
returns void language plpgsql stable set search_path = '' as $fn$
begin
  if auth.uid() is null
     or not coalesce(api_private.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]), false) then
    raise exception 'Editor access required' using errcode = '42501';
  end if;
end
$fn$;

create function api_private.location_stamp_fingerprint(p_venue jsonb)
returns text language sql immutable set search_path = '' as $fn$
  select md5(jsonb_object_agg(g, api_private.location_stamp_values(p_venue, g))::text)
    from unnest(array['identity','place','contact','status']) g
$fn$;

create function api_private.get_location_stamp(p_venue_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  v_venue jsonb;
begin
  perform api_private.assert_location_stamp_staff();
  select to_jsonb(v) into v_venue from public.venues v where v.id = p_venue_id;
  if v_venue is null then raise exception 'Location not found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'fingerprint', api_private.location_stamp_fingerprint(v_venue),
    'gated', coalesce((v_venue ->> 'safety_gated')::boolean, true),
    'merged', v_venue -> 'duplicate_of_id' <> 'null'::jsonb,
    'city', v_venue -> 'city', 'country', v_venue -> 'country',
    'groups', (
      select jsonb_object_agg(g, jsonb_build_object(
        'current', api_private.location_stamp_values(v_venue, g),
        'stamp', case when s.venue_id is null then null else jsonb_build_object(
          'verified_at', s.verified_at, 'method', s.method, 'note', s.note, 'source_url', s.source_url,
          'verified_by', (select p.display_name from public.profiles p where p.user_id = s.verified_by)) end,
        'changed', coalesce((select jsonb_agg(e.key order by e.key) from jsonb_each(s.values) e
                              where not api_private.location_stamp_same(e.key, e.value, v_venue -> e.key)), '[]'::jsonb)))
      from unnest(array['identity','place','contact','status']) g
      left join api_private.location_stamps s on s.venue_id = p_venue_id and s.stamp_group = g));
end
$fn$;

create function api_private.save_location_stamp(
  p_venue_id uuid, p_groups text[], p_fingerprint text, p_method text, p_note text, p_source_url text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_venue jsonb;
  v_gated boolean;
begin
  perform api_private.assert_location_stamp_staff();
  if coalesce(cardinality(p_groups), 0) = 0
     or not p_groups <@ array['identity','place','contact','status'] then
    raise exception 'Choose what you checked' using errcode = '22023';
  end if;
  select to_jsonb(v) into v_venue from public.venues v where v.id = p_venue_id for share;
  if v_venue is null then raise exception 'Location not found' using errcode = 'P0002'; end if;
  if v_venue -> 'duplicate_of_id' <> 'null'::jsonb then
    raise exception 'This location was merged into another one' using errcode = '22023';
  end if;
  -- Stamp exactly what the person saw, not what a job wrote a second later.
  if p_fingerprint is distinct from api_private.location_stamp_fingerprint(v_venue) then
    raise exception 'The location changed in the meantime. Check the values again.' using errcode = 'PT409';
  end if;
  v_gated := coalesce((v_venue ->> 'safety_gated')::boolean, true);

  insert into api_private.location_stamps (venue_id, stamp_group, values, method, note, source_url, verified_by, verified_at)
  select p_venue_id, g, api_private.location_stamp_values(v_venue, g), p_method,
         -- Free text could repeat the address a gated location must not keep.
         case when v_gated then null else nullif(btrim(p_note), '') end,
         nullif(btrim(p_source_url), ''), auth.uid(), now()
    from unnest(p_groups) g group by g
  on conflict (venue_id, stamp_group) do update set
    values = excluded.values, method = excluded.method, note = excluded.note, source_url = excluded.source_url,
    verified_by = excluded.verified_by, verified_at = excluded.verified_at;

  update api_private.location_stamp_attempts a set accepted_at = now()
   where a.venue_id = p_venue_id and a.stamp_group = any(p_groups) and a.accepted_at is null and a.field <> 'duplicate_of_id'
     and api_private.location_stamp_same(a.field, a.attempted_value, v_venue -> a.field);
  return api_private.get_location_stamp(p_venue_id);
end
$fn$;

create function api_private.remove_location_stamp(p_venue_id uuid, p_group text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  perform api_private.assert_location_stamp_staff();
  delete from api_private.location_stamps where venue_id = p_venue_id and stamp_group = p_group;
  return api_private.get_location_stamp(p_venue_id);
end
$fn$;

create function api_private.location_stamp_report(p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
begin
  perform api_private.assert_location_stamp_staff();
  return jsonb_build_object(
    -- Zero attempts means nothing if nobody is watching.
    'recording', exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.venues'::regclass
                          and tgname = 'zzzz_location_stamp_observe' and tgenabled <> 'D'),
    'locations', (select count(distinct venue_id) from api_private.location_stamps),
    'fields', coalesce((select jsonb_agg(to_jsonb(x) order by x.automatic desc, x.field) from (
      select field, count(*) filter (where not by_person) automatic, count(*) filter (where by_person) by_people,
             count(*) filter (where not by_person and accepted_at is not null) accepted
        from api_private.location_stamp_attempts group by field) x), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(to_jsonb(x) order by x.last_seen_at desc) from (
      select a.id, a.venue_id, v.name, v.city, a.field, a.stamped_value, a.attempted_value, a.by_person,
             a.writer, a.hits, a.last_seen_at, a.accepted_at
        from api_private.location_stamp_attempts a join public.venues v on v.id = a.venue_id
       order by a.last_seen_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb));
end
$fn$;

-- ===== 5. public entry points (invoker; the work is in api_private) =====
create function public.get_location_stamp(p_venue_id uuid)
returns jsonb language sql stable set search_path = '' as $fn$ select api_private.get_location_stamp(p_venue_id) $fn$;
create function public.save_location_stamp(
  p_venue_id uuid, p_groups text[], p_fingerprint text, p_method text, p_note text default null, p_source_url text default null)
returns jsonb language sql volatile set search_path = '' as
  $fn$ select api_private.save_location_stamp(p_venue_id, p_groups, p_fingerprint, p_method, p_note, p_source_url) $fn$;
create function public.remove_location_stamp(p_venue_id uuid, p_group text)
returns jsonb language sql volatile set search_path = '' as $fn$ select api_private.remove_location_stamp(p_venue_id, p_group) $fn$;
create function public.location_stamp_report(p_limit integer default 50)
returns jsonb language sql stable set search_path = '' as $fn$ select api_private.location_stamp_report(p_limit) $fn$;

do $grants$
declare
  f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public','api_private')
              and (p.proname like 'location\_stamp\_%' or p.proname like '%\_location\_stamp' or p.proname = 'assert_location_stamp_staff')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.proname in ('get_location_stamp','save_location_stamp','remove_location_stamp','location_stamp_report') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end
$grants$;

-- ===== 6. trigger =====
-- The WHEN keeps unrelated writes (scores, heartbeats) from calling the function at all.
-- Values, not UPDATE OF: BEFORE triggers change columns the statement never named.
-- venues is busy, so retry on a short lock timeout instead of queueing every reader.
do $trigger$
begin
  for i in 1..20 loop
    begin
      set local lock_timeout = '2s';
      create trigger zzzz_location_stamp_observe after update on public.venues for each row
      when ((old.name, old.category, old.address, old.postal_code, old.city_id, old.country_id, old.latitude, old.longitude,
             old.phone, old.email, old.website, old.instagram, old.closure_status, old.duplicate_of_id, old.safety_gated)
        is distinct from
            (new.name, new.category, new.address, new.postal_code, new.city_id, new.country_id, new.latitude, new.longitude,
             new.phone, new.email, new.website, new.instagram, new.closure_status, new.duplicate_of_id, new.safety_gated))
      execute function api_private.observe_location_stamp();
      return;
    exception when lock_not_available then
      if i = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$trigger$;

-- ===== 7. postconditions =====
do $verify$
declare
  v_role text;
begin
  foreach v_role in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(v_role, 'api_private.location_stamps', 'select, insert, update, delete')
       or has_table_privilege(v_role, 'api_private.location_stamp_attempts', 'select, insert, update, delete') then
      raise exception 'P1 failed: % can reach stamps directly', v_role;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.get_location_stamp(uuid)', 'execute')
     or has_function_privilege('anon', 'public.location_stamp_report(integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.save_location_stamp(uuid,text[],text,text,text,text)', 'execute') then
    raise exception 'P2 failed: stamp functions are granted wrongly';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.venues'::regclass and tgname = 'zzzz_location_stamp_observe') then
    raise exception 'P3 failed: nothing records writes to stamped locations';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
