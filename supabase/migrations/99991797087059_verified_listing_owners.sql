-- 99991797087059_verified_listing_owners
--
-- TODO: why this migration exists.

-- Ownership is granted only by independent admin review. Public content RLS stays intact;
-- owners edit a bounded field set through RPCs, never through CMS/table permissions.
create table public.listing_owner_claims (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('organizations','venues','events','marketplace_listings','hotels')),
  entity_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_email text not null,
  listing_name text not null,
  evidence_url text not null check (length(evidence_url) <= 2000 and evidence_url ~ '^https://[^[:space:]]+$'),
  evidence_notes text not null check (length(btrim(evidence_notes)) between 20 and 4000),
  status text not null default 'pending' check (status in ('pending','verified','rejected','revoked','withdrawn')),
  review_notes text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(entity_type, entity_id, user_id)
);
create unique index listing_one_verified_owner on public.listing_owner_claims(entity_type, entity_id) where status = 'verified';
create index listing_owner_claims_user on public.listing_owner_claims(user_id, created_at desc);
create index listing_owner_claims_review on public.listing_owner_claims(status, created_at);

create table public.listing_owner_audit (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.listing_owner_claims(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  changes jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index listing_owner_audit_claim on public.listing_owner_audit(claim_id, created_at desc);
alter table public.listing_owner_claims enable row level security;
alter table public.listing_owner_audit enable row level security;
revoke all on public.listing_owner_claims, public.listing_owner_audit from anon, authenticated;
grant select on public.listing_owner_claims, public.listing_owner_audit to authenticated;
create policy listing_owner_claims_read on public.listing_owner_claims for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin((select auth.uid())));
create policy listing_owner_audit_read on public.listing_owner_audit for select to authenticated
  using (public.is_admin((select auth.uid())) or exists (
    select 1 from public.listing_owner_claims c where c.id = claim_id and c.user_id = (select auth.uid())
  ));

-- Legacy creator/business-profile policies must not bypass verified ownership
-- or the RPC field allowlist. Restrictive policies intersect existing staff RLS.
do $$
declare v_table text; v_native_group text;
begin
  foreach v_table in array array['organizations','venues','events','marketplace_listings','hotels'] loop
    -- Native group events retain their existing creator/group administration.
    v_native_group := 'false';
    if v_table='events' then
      v_native_group := '(group_id is not null and (created_by=(select auth.uid()) or exists (
        select 1 from public.group_memberships gm where gm.group_id=events.group_id
          and gm.user_id=(select auth.uid()) and gm.role in (''admin'',''moderator''))))';
    end if;
    execute format('create policy listing_owner_rpc_updates_only on public.%I as restrictive for update to authenticated
      using ((select public.is_admin(auth.uid())) or (select public.has_role(auth.uid(),''moderator''::public.app_role)) or (select public.has_role(auth.uid(),''editor''::public.app_role)) or %s)
      with check ((select public.is_admin(auth.uid())) or (select public.has_role(auth.uid(),''moderator''::public.app_role)) or (select public.has_role(auth.uid(),''editor''::public.app_role)) or %s)',v_table,v_native_group,v_native_group);
    execute format('create policy listing_owner_staff_delete_only on public.%I as restrictive for delete to authenticated
      using ((select public.is_admin(auth.uid())) or (select public.has_role(auth.uid(),''moderator''::public.app_role)) or %s)',v_table,v_native_group);
  end loop;
end;
$$;

create function public.listing_owner_fields(p_type text) returns text[]
language plpgsql immutable set search_path = '' as $$
begin
  case p_type
    when 'organizations' then return array['name','description','website','phone','email','address'];
    when 'venues' then return array['name','description','website','phone','email','address'];
    when 'hotels' then return array['name','description','website','phone','email','address'];
    when 'events' then return array['title','description','website','ticket_url','start_date','end_date'];
    when 'marketplace_listings' then return array['title','description','website','external_url','price','currency'];
    else raise exception 'Unsupported listing type' using errcode = '22023';
  end case;
end;
$$;

-- Internal: identifiers are admitted only by listing_owner_fields. No arbitrary tables/columns.
create function public.listing_owner_snapshot(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_row jsonb; v_values jsonb; v_fields text[];
begin
  v_fields := public.listing_owner_fields(p_type);
  execute format('select to_jsonb(t) from public.%I t where id = $1', p_type) into v_row using p_id;
  if v_row is null or v_row->>'duplicate_of_id' is not null or v_row->>'archived_at' is not null
     or coalesce(v_row->>'status','active') not in ('active','published')
     or (p_type in ('organizations','marketplace_listings') and coalesce(v_row->>'status','active')<>'active') then
    raise exception 'Listing unavailable' using errcode = 'P0002';
  end if;
  select jsonb_object_agg(key, value) into v_values from jsonb_each(v_row) where key = any(v_fields);
  return jsonb_build_object('name',coalesce(v_row->>'name',v_row->>'title'),
    'slug',v_row->>'slug','values',v_values,'updated_at',v_row->>'updated_at');
end;
$$;

create function public.request_listing_ownership(p_type text, p_id uuid, p_evidence_url text, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_listing jsonb; v_id uuid; v_email text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select email into v_email from auth.users where id = v_uid and email_confirmed_at is not null;
  if v_email is null then
    raise exception 'Verify your account email before requesting ownership' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  -- Serialize requests/approvals for the same listing, including competing claims.
  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_id::text, 0));
  if exists (select 1 from public.listing_owner_claims where entity_type=p_type and entity_id=p_id and status='verified') then
    raise exception 'Listing already has a verified owner';
  end if;
  if (select count(*) from public.listing_owner_claims where user_id=v_uid and status='pending') >= 20 then
    raise exception 'Finish your pending claims before submitting more';
  end if;
  insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes)
  values(p_type,p_id,v_uid,v_email,v_listing->>'name',btrim(p_evidence_url),btrim(p_notes))
  on conflict(entity_type,entity_id,user_id) do update
    set evidence_url=excluded.evidence_url,evidence_notes=excluded.evidence_notes,contact_email=excluded.contact_email,status='pending',
        review_notes=null,reviewed_by=null,reviewed_at=null,updated_at=now()
    where listing_owner_claims.status in ('rejected','withdrawn')
  returning id into v_id;
  if v_id is null then raise exception 'Claim already pending or access revoked; contact support'; end if;
  insert into public.listing_owner_audit(claim_id,actor_id,action) values(v_id,v_uid,'requested');
  return v_id;
end;
$$;

create function public.review_listing_ownership(p_claim_id uuid, p_decision text, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_claim public.listing_owner_claims; v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.is_admin(v_uid) then raise exception 'Admin required' using errcode='42501'; end if;
  if p_decision is null or p_decision not in ('verified','rejected','revoked') or length(btrim(coalesce(p_notes,''))) not between 10 and 4000 then
    raise exception 'Decision and review notes (10–4000 characters) required' using errcode='22023';
  end if;
  select * into v_claim from public.listing_owner_claims where id=p_claim_id;
  if not found then raise exception 'Claim unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_claim.entity_type || ':' || v_claim.entity_id::text, 0));
  select * into v_claim from public.listing_owner_claims where id=p_claim_id for update;
  if v_claim.user_id=v_uid then raise exception 'You cannot review your own ownership claim' using errcode='42501'; end if;
  if not ((v_claim.status='pending' and p_decision in ('verified','rejected')) or (v_claim.status='verified' and p_decision='revoked')) then
    raise exception 'Claim changed; refresh before reviewing';
  end if;
  if p_decision='verified' then
    perform public.listing_owner_snapshot(v_claim.entity_type,v_claim.entity_id);
    if exists (select 1 from public.listing_owner_claims where entity_type=v_claim.entity_type and entity_id=v_claim.entity_id and status='verified') then
      raise exception 'Listing already has a verified owner';
    end if;
  end if;
  update public.listing_owner_claims set status=p_decision, review_notes=btrim(p_notes),
    reviewed_by=v_uid,reviewed_at=now(),updated_at=now() where id=p_claim_id;
  insert into public.listing_owner_audit(claim_id,actor_id,action,changes)
    values(p_claim_id,v_uid,p_decision,jsonb_build_object('notes',btrim(p_notes),'previous_status',v_claim.status));
end;
$$;

create function public.withdraw_listing_ownership(p_claim_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_claim public.listing_owner_claims; v_uid uuid := auth.uid();
begin
  select * into v_claim from public.listing_owner_claims where id=p_claim_id and user_id=v_uid for update;
  if not found or v_claim.status not in ('pending','verified') then raise exception 'Claim unavailable' using errcode='42501'; end if;
  update public.listing_owner_claims set status='withdrawn',updated_at=now() where id=p_claim_id;
  insert into public.listing_owner_audit(claim_id,actor_id,action) values(p_claim_id,v_uid,'withdrawn');
end;
$$;

create function public.get_owned_listing(p_claim_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_claim public.listing_owner_claims;
begin
  select * into v_claim from public.listing_owner_claims where id=p_claim_id and status='verified' and user_id=auth.uid();
  if not found then raise exception 'Verified ownership required' using errcode='42501'; end if;
  return public.listing_owner_snapshot(v_claim.entity_type,v_claim.entity_id);
end;
$$;

create function public.update_owned_listing(p_claim_id uuid, p_changes jsonb, p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_claim public.listing_owner_claims; v_before jsonb; v_after jsonb;
  v_fields text[]; v_key text; v_value jsonb; v_text text; v_assignments text := '';
begin
  -- Locks make revocation effective before any subsequent save; no trust in client ownership.
  select * into v_claim from public.listing_owner_claims
    where id=p_claim_id and user_id=auth.uid() and status='verified' for share;
  if not found then raise exception 'Verified ownership required' using errcode='42501'; end if;
  v_fields := public.listing_owner_fields(v_claim.entity_type);
  execute format('select 1 from public.%I where id=$1 for update',v_claim.entity_type) using v_claim.entity_id;
  v_before := public.listing_owner_snapshot(v_claim.entity_type,v_claim.entity_id);
  if p_expected_updated_at is null or (v_before->>'updated_at')::timestamptz is distinct from p_expected_updated_at then
    raise exception 'Listing changed. Reload before saving to keep the latest edits.' using errcode='40001';
  end if;
  if p_changes is null or jsonb_typeof(p_changes)<>'object' or p_changes='{}'::jsonb then
    raise exception 'No changes supplied' using errcode='22023';
  end if;
  for v_key,v_value in select * from jsonb_each(p_changes) loop
    if not v_key=any(v_fields) then raise exception 'Field cannot be edited: %',v_key using errcode='42501'; end if;
    if jsonb_typeof(v_value) not in ('string','null','number') then raise exception 'Invalid field value' using errcode='22023'; end if;
    v_text := nullif(btrim(v_value #>> '{}'),'');
    if length(v_text)>(case when v_key='description' then 20000 else 2000 end) then raise exception 'Field too long: %',v_key; end if;
    if (v_key in ('name','title','start_date') or (v_key='address' and v_claim.entity_type='venues')) and v_text is null then raise exception 'Field required: %',v_key; end if;
    if v_key in ('website','external_url','ticket_url') and v_text is not null and v_text !~ '^https?://[^[:space:]]+$' then
      raise exception 'Use an http or https URL for %',v_key using errcode='22023';
    end if;
    if v_key='email' and v_text is not null and v_text !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Invalid email'; end if;
    if v_key='currency' and v_text !~ '^[A-Z]{3}$' then raise exception 'Use a three-letter currency code'; end if;
    if v_key='price' and v_text is not null and (v_text !~ '^[0-9]+(\.[0-9]{1,2})?$' or v_text::numeric>100000000) then raise exception 'Invalid price'; end if;
    if v_key in ('start_date','end_date') and v_text is not null and v_text !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(Z|[+-]\d{2}:\d{2})$' then raise exception 'Use an ISO date with a timezone'; end if;
    p_changes := jsonb_set(p_changes,array[v_key],coalesce(to_jsonb(v_text),'null'::jsonb));
    v_assignments := v_assignments || format('%I = r.%I,',v_key,v_key);
  end loop;
  if v_claim.entity_type='events' and
    ((v_before->'values' || p_changes)->>'end_date')::timestamptz <
    ((v_before->'values' || p_changes)->>'start_date')::timestamptz then
    raise exception 'End must be after start';
  end if;
  perform set_config('app.actor','verified-owner:' || auth.uid()::text,true);
  execute format('update public.%1$I t set %2$s updated_at=clock_timestamp() from jsonb_populate_record(null::public.%1$I,$1) r where t.id=$2',
    v_claim.entity_type,v_assignments) using p_changes,v_claim.entity_id;
  v_after := public.listing_owner_snapshot(v_claim.entity_type,v_claim.entity_id);
  insert into public.listing_owner_audit(claim_id,actor_id,action,changes)
    values(p_claim_id,auth.uid(),'updated',jsonb_build_object('before',v_before->'values','after',v_after->'values'));
  return v_after;
end;
$$;

revoke all on function public.listing_owner_fields(text), public.listing_owner_snapshot(text,uuid) from public, anon, authenticated;
revoke all on function public.request_listing_ownership(text,uuid,text,text), public.review_listing_ownership(uuid,text,text),
  public.withdraw_listing_ownership(uuid), public.get_owned_listing(uuid), public.update_owned_listing(uuid,jsonb,timestamptz) from public,anon;
grant execute on function public.request_listing_ownership(text,uuid,text,text), public.review_listing_ownership(uuid,text,text),
  public.withdraw_listing_ownership(uuid), public.get_owned_listing(uuid), public.update_owned_listing(uuid,jsonb,timestamptz) to authenticated;
