-- Operators maintain their own cruises (stage 3b + 3c).
--
-- Rights are INHERITED from the organisation: a verified owner of an
-- organisation (listing_owner_claims, entity_type 'organizations',
-- status 'verified') manages every cruise whose cruise_sailings.organization_id
-- is that organisation. No per-sailing claim. Revoking or withdrawing the
-- organisation claim removes the right on the next call, because every RPC
-- below re-reads the claim.
--
-- 1. my_managed_cruises(): the caller's cruises, with whether a change
--    request is already waiting.
-- 2. update_managed_cruise(event, changes, expected_updated_at): the fields an
--    operator may change WITHOUT review, live at once (product decision
--    2026-12-16): booking status, price from + currency, what the price
--    includes, booking link, description. Saving stamps status_checked_at, so
--    the "status as of" date readers see is the operator's own confirmation.
--    Optimistic lock on events.updated_at, audit in listing_owner_audit.
-- 3. request_cruise_change(event, data): anything else (title, dates, ship,
--    route) becomes a community_submissions 'cruise' row marked as a change
--    request for that event, reviewed in the existing take-over panel. One
--    open request per event.
-- 4. accept_cruise_submission learns change requests: for a change request on
--    its own target event it OVERWRITES title and dates (a normal take-over
--    only fills empty fields, which would silently drop a date correction).
--    Patched from the live definition, not restated.
--
-- Port legality is not editable anywhere here; it is computed at read time.
-- The event's place stays the departure port, so the safety_gated trigger on
-- events keeps deciding visibility.

begin;

-- ---------------------------------------------------------------------------
-- 0. The caller's verified claim on the organisation that runs this cruise
-- ---------------------------------------------------------------------------
create or replace function public.cruise_owner_claim(p_event_id uuid)
returns uuid
language sql
stable
security definer
set search_path to ''
as $fn$
  select c.id
  from public.cruise_sailings s
  join public.listing_owner_claims c
    on c.entity_type = 'organizations'
   and c.entity_id = s.organization_id
   and c.status = 'verified'
   and c.user_id = auth.uid()
  where s.event_id = p_event_id
  limit 1;
$fn$;

revoke all on function public.cruise_owner_claim(uuid) from public, anon, authenticated;
grant execute on function public.cruise_owner_claim(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 1. List
-- ---------------------------------------------------------------------------
create or replace function public.my_managed_cruises()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $fn$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.start_date), '[]'::jsonb)
  from (
    select e.id as event_id,
           c.id as claim_id,
           s.organization_id,
           o.name as organization_name,
           e.title,
           e.slug,
           e.start_date,
           e.end_date,
           e.description,
           e.ticket_url,
           e.price_min,
           e.currency,
           e.updated_at,
           s.ship_name,
           s.booking_status,
           s.status_checked_at,
           s.price_includes,
           exists (
             select 1 from public.community_submissions cs
             where cs.content_type = 'cruise'
               and cs.status = 'pending'
               and cs.data->>'target_event_id' = e.id::text
           ) as change_pending
    from public.listing_owner_claims c
    join public.organizations o on o.id = c.entity_id
    join public.cruise_sailings s on s.organization_id = c.entity_id
    join public.events e on e.id = s.event_id
    where c.entity_type = 'organizations'
      and c.status = 'verified'
      and c.user_id = auth.uid()
      and e.duplicate_of_id is null
      and coalesce(e.end_date, e.start_date) >= now() - interval '1 day'
    order by e.start_date
    limit 300
  ) x;
$fn$;

revoke all on function public.my_managed_cruises() from public, anon;
grant execute on function public.my_managed_cruises() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Live update of the fields an operator may change without review
-- ---------------------------------------------------------------------------
create or replace function public.update_managed_cruise(
  p_event_id            uuid,
  p_changes             jsonb,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $fn$
declare
  v_claim   uuid;
  v_before  jsonb;
  v_after   jsonb;
  v_key     text;
  v_text    text;
  v_updated timestamptz;
  v_status  text;
  v_price   numeric;
  v_cur     text;
  v_incl    text[];
  v_url     text;
  v_desc    text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  v_claim := public.cruise_owner_claim(p_event_id);
  if v_claim is null then
    raise exception 'Only a verified owner of the operator can change this cruise'
      using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'No changes supplied' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_changes) loop
    if v_key not in ('booking_status', 'price_min', 'currency', 'price_includes',
                     'ticket_url', 'description') then
      raise exception 'Field cannot be changed here: %. Request a change instead.', v_key
        using errcode = '42501';
    end if;
  end loop;

  select e.updated_at into v_updated from public.events e where e.id = p_event_id for update;
  perform 1 from public.cruise_sailings where event_id = p_event_id for update;
  -- A claim may be withdrawn or the operator reassigned while row locks wait.
  select c.id into v_claim
  from public.cruise_sailings s
  join public.listing_owner_claims c on c.entity_type = 'organizations'
    and c.entity_id = s.organization_id and c.status = 'verified' and c.user_id = auth.uid()
  where s.event_id = p_event_id
  limit 1 for share of c;
  if v_claim is null then
    raise exception 'Only a verified owner of the operator can change this cruise'
      using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_updated is distinct from p_expected_updated_at then
    raise exception 'This cruise changed. Reload before saving to keep the latest edits.'
      using errcode = '40001';
  end if;

  select jsonb_build_object(
           'booking_status', s.booking_status, 'price_includes', to_jsonb(s.price_includes),
           'status_checked_at', s.status_checked_at,
           'price_min', e.price_min, 'currency', e.currency,
           'ticket_url', e.ticket_url, 'description', e.description)
    into v_before
  from public.events e join public.cruise_sailings s on s.event_id = e.id
  where e.id = p_event_id;

  v_status := coalesce(p_changes->>'booking_status', v_before->>'booking_status');
  if v_status not in ('on_sale', 'limited', 'sold_out', 'waitlist') then
    raise exception 'Invalid booking status' using errcode = '22023';
  end if;

  if p_changes ? 'price_min' then
    v_text := nullif(btrim(p_changes->>'price_min'), '');
    if v_text is not null and (v_text !~ '^[0-9]+(\.[0-9]{1,2})?$' or v_text::numeric > 100000000) then
      raise exception 'Invalid price' using errcode = '22023';
    end if;
    v_price := v_text::numeric;
  else
    v_price := (v_before->>'price_min')::numeric;
  end if;

  v_cur := case when p_changes ? 'currency' then nullif(btrim(p_changes->>'currency'), '')
                else v_before->>'currency' end;
  if v_cur is not null and v_cur !~ '^[A-Z]{3}$' then
    raise exception 'Use a three-letter currency code' using errcode = '22023';
  end if;
  if v_price is not null and v_cur is null then
    raise exception 'A price needs a currency' using errcode = '22023';
  end if;

  if p_changes ? 'price_includes' then
    if jsonb_typeof(p_changes->'price_includes') <> 'array' then
      raise exception 'price_includes must be a list' using errcode = '22023';
    end if;
    v_incl := array(select jsonb_array_elements_text(p_changes->'price_includes'));
    if not v_incl <@ array['taxes', 'port_fees', 'gratuities', 'drinks', 'wifi'] then
      raise exception 'Unknown price_includes value' using errcode = '22023';
    end if;
  else
    v_incl := array(select jsonb_array_elements_text(v_before->'price_includes'));
  end if;

  v_url := case when p_changes ? 'ticket_url' then nullif(btrim(p_changes->>'ticket_url'), '')
                else v_before->>'ticket_url' end;
  if v_url is null or v_url !~ '^https?://[^[:space:]]+$'
     or public.event_quality_url_is_safe(v_url) is not true then
    raise exception 'Use a public http or https booking link' using errcode = '22023';
  end if;

  v_desc := case when p_changes ? 'description' then nullif(btrim(p_changes->>'description'), '')
                 else v_before->>'description' end;
  if length(v_desc) > 20000 then
    raise exception 'Description too long' using errcode = '22023';
  end if;

  perform set_config('app.actor', 'verified-owner:' || auth.uid()::text, true);

  update public.cruise_sailings set
    booking_status    = v_status,
    price_includes    = v_incl,
    -- The operator just looked at this sailing: that is the confirmation the
    -- "status as of" date stands for.
    status_checked_at = now(),
    updated_at        = now()
  where event_id = p_event_id;

  update public.events set
    price_min   = v_price,
    currency    = v_cur,
    ticket_url  = v_url,
    description = v_desc,
    updated_at  = clock_timestamp()
  where id = p_event_id
  returning updated_at into v_updated;

  v_after := jsonb_build_object(
    'booking_status', v_status, 'price_includes', to_jsonb(v_incl),
    'status_checked_at', now(), 'price_min', v_price, 'currency', v_cur,
    'ticket_url', v_url, 'description', v_desc);

  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
  values (v_claim, auth.uid(), 'cruise_updated',
          jsonb_build_object('event_id', p_event_id, 'before', v_before, 'after', v_after));

  return v_after || jsonb_build_object('updated_at', v_updated);
end;
$fn$;

revoke all on function public.update_managed_cruise(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.update_managed_cruise(uuid, jsonb, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Change request for everything else
-- ---------------------------------------------------------------------------
create or replace function public.request_cruise_change(p_event_id uuid, p_data jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path to ''
as $fn$
declare
  v_claim uuid;
  v_org   uuid;
  v_id    uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  v_claim := public.cruise_owner_claim(p_event_id);
  if v_claim is null then
    raise exception 'Only a verified owner of the operator can request changes to this cruise'
      using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object'
     or nullif(btrim(p_data->>'title'), '') is null
     or nullif(p_data->>'start_date', '') is null
     or nullif(p_data->>'end_date', '') is null
     or jsonb_typeof(p_data#>'{cruise,ports}') is distinct from 'array'
     or jsonb_array_length(p_data#>'{cruise,ports}') = 0 then
    raise exception 'A change request needs a title, dates and the itinerary' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('cruise-change:' || p_event_id::text, 0));
  select organization_id into v_org from public.cruise_sailings
    where event_id = p_event_id for share;
  select c.id into v_claim from public.listing_owner_claims c
  where c.entity_type = 'organizations' and c.entity_id = v_org
    and c.status = 'verified' and c.user_id = auth.uid()
  limit 1 for share;
  if v_claim is null then
    raise exception 'Only a verified owner of the operator can request changes to this cruise'
      using errcode = '42501';
  end if;
  if exists (
    select 1 from public.community_submissions
    where content_type = 'cruise' and status = 'pending'
      and data->>'target_event_id' = p_event_id::text
  ) then
    raise exception 'A change request for this cruise is already waiting for review'
      using errcode = '23505';
  end if;

  insert into public.community_submissions (content_type, data, submitted_by)
  values (
    'cruise',
    jsonb_set(
      p_data || jsonb_build_object(
        'event_type', 'cruise',
        'target_event_id', p_event_id,
        'change_request', true,
        'owner_claim_id', v_claim),
      '{cruise,organizer}',
      -- The operator cannot reassign its cruise to another organisation.
      jsonb_build_object('organization_id', v_org, 'name', null, 'website', null),
      true),
    auth.uid())
  returning id into v_id;

  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
  values (v_claim, auth.uid(), 'cruise_change_requested',
          jsonb_build_object('event_id', p_event_id, 'submission_id', v_id));
  return v_id;
end;
$fn$;

revoke all on function public.request_cruise_change(uuid, jsonb) from public, anon;
grant execute on function public.request_cruise_change(uuid, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. accept_cruise_submission: a change request overwrites title and dates
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_sig  constant text := 'public.accept_cruise_submission(uuid,uuid,jsonb)';
  v_src  text := pg_get_functiondef(v_sig::regprocedure);
  v_code text := regexp_replace(pg_get_functiondef(v_sig::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  a1 constant text := '  v_port_rows jsonb;';
  a2 constant text := '  v_end    := nullif(v_data->>''end_date'', '''')::date;';
  a3 constant text := '      event_type  = ''cruise'',';
  a4 constant text := '      end_date    = coalesce(e.end_date, ((v_end::timestamp + interval ''12 hours'') at time zone v_tz)),';
  a text;
begin
  if position('v_change' in v_code) > 0 then
    raise notice 'accept_cruise_submission already handles change requests';
    return;
  end if;
  foreach a in array array[a1, a2, a3, a4] loop
    if (length(v_code) - length(replace(v_code, a, ''))) / length(a) <> 1
       or (length(v_src) - length(replace(v_src, a, ''))) / length(a) <> 1 then
      raise exception 'accept_cruise_submission: anchor not found exactly once: %', a;
    end if;
  end loop;
  v_src := replace(v_src, a1, a1 || chr(10) || '  v_change  boolean;');
  v_src := replace(v_src, a2, a2 || chr(10) ||
    '  v_change := p_event_id is not null' || chr(10) ||
    '    and coalesce((v_data->>''change_request'')::boolean, false)' || chr(10) ||
    '    and v_data->>''target_event_id'' = p_event_id::text;');
  v_src := replace(v_src, a3, a3 || chr(10) ||
    '      title       = case when v_change then v_title else e.title end,' || chr(10) ||
    '      start_date  = case when v_change then (v_start::timestamp at time zone v_tz) else e.start_date end,' || chr(10) ||
    '      updated_at  = clock_timestamp(),');
  v_src := replace(v_src, a4,
    '      end_date    = case when v_change then ((v_end::timestamp + interval ''12 hours'') at time zone v_tz)' || chr(10) ||
    '                         else coalesce(e.end_date, ((v_end::timestamp + interval ''12 hours'') at time zone v_tz)) end,');
  execute v_src;
end;
$patch$;

-- ---------------------------------------------------------------------------
-- Postconditions
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_code text := regexp_replace(
    pg_get_functiondef('public.accept_cruise_submission(uuid,uuid,jsonb)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('title       = case when v_change then v_title else e.title end' in v_code) = 0 then
    raise exception 'P1 failed: accept_cruise_submission does not apply change-request titles';
  end if;
  if position('has_role_jwt(''admin'')' in v_code) = 0 then
    raise exception 'P2 failed: accept_cruise_submission lost its admin gate';
  end if;
  if has_function_privilege('anon', 'public.update_managed_cruise(uuid,jsonb,timestamptz)', 'EXECUTE')
     or has_function_privilege('anon', 'public.request_cruise_change(uuid,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.my_managed_cruises()', 'EXECUTE') then
    raise exception 'P3 failed: anon can execute an operator RPC';
  end if;
  if has_function_privilege('authenticated', 'public.cruise_owner_claim(uuid)', 'EXECUTE') then
    raise exception 'P4 failed: cruise_owner_claim is callable by clients';
  end if;
  if position('updated_at  = clock_timestamp(),' in v_code) = 0 then
    raise exception 'P5 failed: reviewed changes do not invalidate stale owner forms';
  end if;
end;
$verify$;

commit;
