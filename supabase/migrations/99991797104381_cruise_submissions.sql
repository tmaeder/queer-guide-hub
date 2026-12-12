-- Cruise submissions: the public "add event" form, with event type Cruise,
-- stores a community_submissions row with content_type 'cruise'. It is not
-- staged into the event pipeline (source-community-submissions maps only the
-- content types it knows to a target table, and 'cruise' is not one of them):
-- the pipeline commits automatically and knows nothing about ships or
-- itineraries, and many sailings already exist as scraped events that a person
-- has to recognise. An admin takes a submission over here instead.
--
-- 1. cruise_submission_candidates(id): existing events the submission may
--    describe (same sailing window, plus a matching title word, ship or port).
-- 2. accept_cruise_submission(id, event_id, data): ONE transaction that
--    creates the event (or completes the chosen existing one), links or
--    creates the organiser, saves sailing + itinerary through
--    admin_save_cruise, and marks the submission approved with its target.
-- 3. A guard so a plain "approve" can never mark a cruise submission approved
--    without having created anything (the 40-day "approved, nothing happened"
--    failure of the staging inbox, one table over).
--
-- Safety: the event's location is the departure port, so the existing
-- safety_gated trigger on events decides visibility as for every other event.
-- Port-level legality is computed at read time (cruise_country_risk); nothing
-- here stores or overrides it.

begin;

-- ---------------------------------------------------------------------------
-- 1. Candidates
-- ---------------------------------------------------------------------------
create or replace function public.cruise_submission_candidates(p_submission_id uuid)
returns table (
  id          uuid,
  title       text,
  slug        text,
  start_date  timestamptz,
  end_date    timestamptz,
  event_type  text,
  city        text,
  venue_name  text,
  has_sailing boolean,
  ship_name   text,
  reasons     text[]
)
language plpgsql
stable
security definer
set search_path to 'public'
as $fn$
declare
  v_data  jsonb;
  v_start date;
  v_end   date;
  v_ship  text;
  v_words text[];
  v_cities uuid[];
begin
  if not public.has_any_role_jwt(array['admin', 'moderator']::public.app_role[]) then
    raise exception 'cruise_submission_candidates: admin or moderator role required'
      using errcode = '42501';
  end if;

  select cs.data into v_data
  from public.community_submissions cs
  where cs.id = p_submission_id and cs.content_type = 'cruise';
  if v_data is null then
    return;
  end if;

  v_start := nullif(v_data->>'start_date', '')::date;
  v_end   := coalesce(nullif(v_data->>'end_date', '')::date, v_start);
  v_ship  := lower(nullif(btrim(v_data#>>'{cruise,sailing,ship_name}'), ''));
  -- Title words of 4+ letters, minus the words every cruise title shares.
  v_words := array(
    select distinct w
    from regexp_split_to_table(lower(coalesce(v_data->>'title', '')), '[^[:alnum:]]+') w
    where length(w) >= 4
      and w not in ('cruise', 'cruises', 'sailing', 'voyage', 'gay', 'lgbt', 'lgbtq',
                    'queer', 'lesbian', 'with', 'from', 'days', 'nights', 'night', 'the')
  );
  v_cities := array(
    select (p->>'city_id')::uuid
    from jsonb_array_elements(coalesce(v_data#>'{cruise,ports}', '[]'::jsonb)) p
    where nullif(p->>'city_id', '') is not null
  );
  if v_start is null then
    return;
  end if;

  return query
  with cand as (
    select e.id, e.title, e.slug, e.start_date, e.end_date, e.event_type, e.city,
           e.venue_name, e.city_id,
           s.event_id is not null as has_sailing,
           s.ship_name
    from public.events e
    left join public.cruise_sailings s on s.event_id = e.id
    where e.duplicate_of_id is null
      and e.start_date::date between v_start - 3 and v_end + 1
  )
  select c.id, c.title, c.slug, c.start_date, c.end_date, c.event_type, c.city,
         c.venue_name, c.has_sailing, c.ship_name,
         array_remove(array[
           case when c.event_type = 'cruise' then 'cruise_type' end,
           case when v_ship is not null and (
                  lower(coalesce(c.ship_name, '')) = v_ship
                  or position(v_ship in lower(coalesce(c.title, ''))) > 0
                  or position(v_ship in lower(coalesce(c.venue_name, ''))) > 0)
                then 'ship' end,
           case when exists (
                  select 1 from unnest(v_words) w
                  where position(w in lower(coalesce(c.title, ''))) > 0)
                then 'title_word' end,
           case when c.city_id = any(v_cities) then 'port_city' end
         ], null) as reasons
  from cand c
  where c.event_type = 'cruise'
     or c.city_id = any(v_cities)
     or (v_ship is not null and (
           lower(coalesce(c.ship_name, '')) = v_ship
           or position(v_ship in lower(coalesce(c.title, ''))) > 0
           or position(v_ship in lower(coalesce(c.venue_name, ''))) > 0))
     or exists (
          select 1 from unnest(v_words) w
          where position(w in lower(coalesce(c.title, ''))) > 0)
  order by
    (v_ship is not null and lower(coalesce(c.ship_name, '')) = v_ship) desc,
    c.event_type = 'cruise' desc,
    abs(c.start_date::date - v_start),
    c.title
  limit 12;
end;
$fn$;

revoke all on function public.cruise_submission_candidates(uuid) from public, anon;
grant execute on function public.cruise_submission_candidates(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1b. Port cities for the review preview: country and legal risk per city,
--     through cruise_country_risk so the preview and the published warning
--     come from the same predicate.
-- ---------------------------------------------------------------------------
create or replace function public.cruise_submission_port_cities(p_city_ids uuid[])
returns table (
  city_id      uuid,
  city_name    text,
  city_slug    text,
  latitude     numeric,
  longitude    numeric,
  country_id   uuid,
  country_name text,
  country_code text,
  country_slug text,
  risk         jsonb
)
language sql
stable
security definer
set search_path to 'public'
as $fn$
  select c.id, c.name, c.slug, c.latitude::numeric, c.longitude::numeric,
         co.id, co.name, co.code, co.slug,
         public.cruise_country_risk(co.id)
  from public.cities c
  left join public.countries co on co.id = c.country_id
  where c.id = any(p_city_ids)
    and public.has_any_role_jwt(array['admin', 'moderator']::public.app_role[]);
$fn$;

revoke all on function public.cruise_submission_port_cities(uuid[]) from public, anon;
grant execute on function public.cruise_submission_port_cities(uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Accept
-- ---------------------------------------------------------------------------
create or replace function public.accept_cruise_submission(
  p_submission_id uuid,
  p_event_id      uuid  default null,
  p_data          jsonb default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
as $fn$
declare
  v_sub      public.community_submissions%rowtype;
  v_data     jsonb;
  v_cruise   jsonb;
  v_ports    jsonb;
  v_start    date;
  v_end      date;
  v_title    text;
  v_first    jsonb;
  v_city     public.cities%rowtype;
  v_tz       text;
  v_org      uuid;
  v_org_name text;
  v_org_web  text;
  v_event    uuid;
  v_created  boolean := false;
  v_prov     jsonb;
  v_sailing  jsonb;
  v_port_rows jsonb;
begin
  if not public.has_role_jwt('admin') then
    raise exception 'accept_cruise_submission: admin role required' using errcode = '42501';
  end if;

  select * into v_sub from public.community_submissions
  where id = p_submission_id for update;
  if not found then
    raise exception 'accept_cruise_submission: submission % not found', p_submission_id
      using errcode = 'P0002';
  end if;
  if v_sub.content_type <> 'cruise' then
    raise exception 'accept_cruise_submission: submission % is not a cruise', p_submission_id
      using errcode = '22023';
  end if;
  if v_sub.status = 'approved' and v_sub.promoted_to_id is not null then
    raise exception 'accept_cruise_submission: already taken over as event %', v_sub.promoted_to_id
      using errcode = '23505';
  end if;

  -- The reviewer may correct the payload (resolve ports, fix a date). The
  -- corrected payload replaces the stored one, so the submission row shows
  -- exactly what was published.
  v_data   := coalesce(p_data, v_sub.data);
  v_cruise := v_data->'cruise';
  v_ports  := coalesce(v_cruise->'ports', '[]'::jsonb);
  v_title  := nullif(btrim(v_data->>'title'), '');
  v_start  := nullif(v_data->>'start_date', '')::date;
  v_end    := nullif(v_data->>'end_date', '')::date;

  if v_title is null then
    raise exception 'accept_cruise_submission: title missing' using errcode = '22023';
  end if;
  if v_start is null or v_end is null or v_end < v_start then
    raise exception 'accept_cruise_submission: start and end date required, end not before start'
      using errcode = '22023';
  end if;
  if jsonb_typeof(v_ports) <> 'array' or jsonb_array_length(v_ports) = 0 then
    raise exception 'accept_cruise_submission: itinerary missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_ports) p
    where not coalesce((p->>'is_sea_day')::boolean, false)
      and nullif(p->>'city_id', '') is null
  ) then
    raise exception 'accept_cruise_submission: every port call needs a city; pick one for each unresolved port'
      using errcode = '22023';
  end if;

  -- Departure port = first port call.
  select p into v_first
  from jsonb_array_elements(v_ports) with ordinality as x(p, ord)
  where not coalesce((p->>'is_sea_day')::boolean, false)
  order by ord
  limit 1;
  select * into v_city from public.cities where id = (v_first->>'city_id')::uuid;
  if not found then
    raise exception 'accept_cruise_submission: departure port city % not found', v_first->>'city_id'
      using errcode = 'P0002';
  end if;
  v_tz := coalesce(v_city.timezone, 'UTC');

  -- Organiser: an existing organisation the submitter picked, else an exact
  -- name match, else a new organisation with role organizer.
  v_org      := nullif(v_cruise#>>'{organizer,organization_id}', '')::uuid;
  v_org_name := nullif(btrim(v_cruise#>>'{organizer,name}'), '');
  v_org_web  := nullif(btrim(v_cruise#>>'{organizer,website}'), '');
  if v_org is not null and not exists (
    select 1 from public.organizations where id = v_org and duplicate_of_id is null
  ) then
    v_org := null;
  end if;
  if v_org is null and v_org_name is not null then
    select o.id into v_org
    from public.organizations o
    where o.duplicate_of_id is null and lower(o.name) = lower(v_org_name)
    order by (o.status = 'active') desc, o.created_at
    limit 1;
    if v_org is null then
      v_org := public.org_mint(
        v_org_name, v_org_web, null, null, null, 'organizer',
        jsonb_build_object('source', 'community_submission', 'submission_id', p_submission_id));
    end if;
  end if;
  if v_org is not null then
    update public.organizations
    set roles = roles || array['organizer']
    where id = v_org and not ('organizer' = any(roles));
  end if;

  v_prov := jsonb_build_object(
    'source', 'community_submission',
    'submission_id', p_submission_id,
    'accepted_by', auth.uid(),
    'accepted_at', now());

  if p_event_id is null then
    insert into public.events (
      title, description, event_type, start_date, end_date, edition,
      city_id, country_id, latitude, longitude, timezone,
      website, ticket_url, price_min, currency,
      data_source, external_id, status, field_provenance)
    values (
      v_title,
      nullif(btrim(v_data->>'description'), ''),
      'cruise',
      (v_start::timestamp at time zone v_tz),
      ((v_end::timestamp + interval '12 hours') at time zone v_tz),
      nullif(btrim(v_data->>'edition'), ''),
      v_city.id, v_city.country_id, v_city.latitude, v_city.longitude, v_city.timezone,
      v_org_web,
      nullif(btrim(v_data->>'ticket_url'), ''),
      nullif(v_data->>'price_min', '')::numeric,
      nullif(v_data->>'currency', ''),
      'community_submission', p_submission_id::text, 'active',
      jsonb_build_object('_submission', v_prov))
    returning id into v_event;
    v_created := true;
  else
    -- Complete the chosen event. It IS a cruise now; everything else is
    -- filled only where empty, so scraped or hand-curated values survive.
    update public.events e set
      event_type  = 'cruise',
      end_date    = coalesce(e.end_date, ((v_end::timestamp + interval '12 hours') at time zone v_tz)),
      description = coalesce(nullif(e.description, ''), nullif(btrim(v_data->>'description'), '')),
      ticket_url  = coalesce(nullif(e.ticket_url, ''), nullif(btrim(v_data->>'ticket_url'), '')),
      website     = coalesce(nullif(e.website, ''), v_org_web),
      price_min   = coalesce(e.price_min, nullif(v_data->>'price_min', '')::numeric),
      currency    = coalesce(e.currency, nullif(v_data->>'currency', '')),
      city_id     = coalesce(e.city_id, v_city.id),
      country_id  = coalesce(e.country_id, v_city.country_id),
      field_provenance = coalesce(e.field_provenance, '{}'::jsonb)
                         || jsonb_build_object('_submission', v_prov)
    where e.id = p_event_id and e.duplicate_of_id is null
    returning e.id into v_event;
    if v_event is null then
      raise exception 'accept_cruise_submission: event % not found or merged away', p_event_id
        using errcode = 'P0002';
    end if;
  end if;

  v_sailing := jsonb_build_object(
    'organization_id',   v_org,
    'ship_name',         v_cruise#>>'{sailing,ship_name}',
    'cruise_line',       v_cruise#>>'{sailing,cruise_line}',
    'sailing_type',      v_cruise#>>'{sailing,sailing_type}',
    'crowd',             v_cruise#>>'{sailing,crowd}',
    'nights',            coalesce(v_cruise#>>'{sailing,nights}', (v_end - v_start)::text),
    'return_city_id',    null,
    'region',            v_cruise#>>'{sailing,region}',
    'booking_status',    v_cruise#>>'{sailing,booking_status}',
    'status_checked_at', v_sub.submitted_at,
    'price_includes',    coalesce(v_cruise#>'{sailing,price_includes}', '[]'::jsonb));

  -- The itinerary keeps only the keys admin_save_cruise reads.
  select coalesce(jsonb_agg(jsonb_build_object(
           'day_number',   p->'day_number',
           'port_date',    p->'port_date',
           'is_sea_day',   coalesce((p->>'is_sea_day')::boolean, false),
           'city_id',      case when coalesce((p->>'is_sea_day')::boolean, false)
                                then null else p->'city_id' end,
           'arrive_time',  p->'arrive_time',
           'depart_time',  p->'depart_time',
           'is_overnight', coalesce((p->>'is_overnight')::boolean, false),
           'status',       coalesce(p->>'status', 'scheduled'),
           'note',         p->'note') order by ord), '[]'::jsonb)
  into v_port_rows
  from jsonb_array_elements(v_ports) with ordinality as x(p, ord);

  perform public.admin_save_cruise(v_event, v_sailing, v_port_rows);

  update public.community_submissions set
    data              = v_data,
    status            = 'approved',
    promoted_to_id    = v_event,
    promoted_to_table = 'events',
    reviewed_by       = auth.uid(),
    reviewed_at       = now()
  where id = p_submission_id;

  return jsonb_build_object(
    'event_id', v_event,
    'created', v_created,
    'organization_id', v_org);
end;
$fn$;

revoke all on function public.accept_cruise_submission(uuid, uuid, jsonb) from public, anon;
grant execute on function public.accept_cruise_submission(uuid, uuid, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. No "approved, nothing created" for cruises
-- ---------------------------------------------------------------------------
create or replace function public.tg_cruise_submission_requires_event()
returns trigger
language plpgsql
set search_path to 'public'
as $fn$
begin
  if new.content_type = 'cruise'
     and new.status = 'approved'
     and old.status is distinct from 'approved'
     and new.promoted_to_id is null then
    raise exception 'A cruise submission is taken over with "Take over cruise" in the review panel, which creates the event and its itinerary. Plain approval would create nothing.'
      using errcode = '22023';
  end if;
  return new;
end;
$fn$;

drop trigger if exists cruise_submission_requires_event on public.community_submissions;
create trigger cruise_submission_requires_event
  before update of status on public.community_submissions
  for each row execute function public.tg_cruise_submission_requires_event();

-- ---------------------------------------------------------------------------
-- Postconditions
-- ---------------------------------------------------------------------------
do $verify$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'cruise_submission_requires_event'
      and tgrelid = 'public.community_submissions'::regclass and not tgisinternal
  ) then
    raise exception 'P1 failed: guard trigger missing';
  end if;
  if has_function_privilege('anon', 'public.accept_cruise_submission(uuid,uuid,jsonb)', 'EXECUTE') then
    raise exception 'P2 failed: anon can execute accept_cruise_submission';
  end if;
  if has_function_privilege('anon', 'public.cruise_submission_candidates(uuid)', 'EXECUTE') then
    raise exception 'P3 failed: anon can execute cruise_submission_candidates';
  end if;
  -- Searched in the code only: a comment naming the gate must not satisfy it.
  if position('has_role_jwt(''admin'')' in regexp_replace(pg_get_functiondef(
       'public.accept_cruise_submission(uuid,uuid,jsonb)'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P4 failed: accept_cruise_submission lost its admin gate';
  end if;
end;
$verify$;

commit;
