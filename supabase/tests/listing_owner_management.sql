-- Run with psql -v ON_ERROR_STOP=1. Uses existing canonical listings and three
-- existing accounts; every claim, review and content edit rolls back.
begin;
do $$
declare v_owner uuid; v_other uuid; v_admin uuid; v_type text; v_id uuid; v_targets jsonb := '{}';
begin
  select id into v_admin from auth.users where public.is_admin(id) and email_confirmed_at is not null limit 1;
  select id into v_owner from auth.users u where not public.is_admin(id) and email_confirmed_at is not null
    and not exists(select 1 from public.listing_owner_claims c where c.user_id=u.id) limit 1;
  select id into v_other from auth.users where not public.is_admin(id) and email_confirmed_at is not null and id<>v_owner limit 1;
  if v_owner is null or v_other is null or v_admin is null then raise exception 'Need admin and two confirmed member accounts'; end if;
  perform set_config('test.owner',v_owner::text,true);
  perform set_config('test.other',v_other::text,true);
  perform set_config('test.admin',v_admin::text,true);
  foreach v_type in array array['organizations','venues','events','marketplace_listings','hotels'] loop
    execute format('select t.id from public.%I t where to_jsonb(t)->>''duplicate_of_id'' is null
      and to_jsonb(t)->>''archived_at'' is null
      and coalesce(to_jsonb(t)->>''status'',''active'') in (''active'',''published'')
      and ($1 not in (''organizations'',''marketplace_listings'') or coalesce(to_jsonb(t)->>''status'',''active'')=''active'')
      and not exists(select 1 from public.listing_owner_claims c where c.entity_type=$1 and c.entity_id=t.id) limit 1',v_type)
      into v_id using v_type;
    if v_id is null then raise exception 'Need a canonical % fixture',v_type; end if;
    v_targets := v_targets || jsonb_build_object(v_type,v_id);
  end loop;
  perform set_config('test.targets',v_targets::text,true);
  if has_function_privilege('anon','public.update_owned_listing(uuid,jsonb,timestamptz)','execute')
    or has_function_privilege('anon','public.request_listing_ownership(text,uuid,text,text)','execute')
    or has_function_privilege('authenticated','public.listing_owner_snapshot(text,uuid)','execute') then
    raise exception 'Internal/anonymous RPC privileges leaked';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  v_type text; v_id uuid; v_claim uuid; v_competing uuid; v_listing jsonb; v_saved jsonb;
  v_denied boolean; v_bad jsonb; v_counts integer;
begin
  foreach v_type in array array['organizations','venues','events','marketplace_listings','hotels'] loop
    v_id := (current_setting('test.targets')::jsonb->>v_type)::uuid;
    perform set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
    v_claim := public.request_listing_ownership(v_type,v_id,'https://example.org/team','Test official owner evidence, rollback only.');
    begin
      perform public.get_owned_listing(v_claim);
      raise exception 'Pending claim granted edit access';
    exception when insufficient_privilege then null; end;
    begin
      perform public.review_listing_ownership(v_claim,'verified','Member must not approve');
      raise exception 'Member approved ownership';
    exception when insufficient_privilege then null; end;
    begin
      update public.listing_owner_claims set status='verified' where id=v_claim;
      raise exception 'Direct claim modification allowed';
    exception when insufficient_privilege then null; end;
    begin
      execute format('update public.%I set description=''Unverified bypass'' where id=$1',v_type) using v_id;
      get diagnostics v_counts = row_count;
      if v_counts<>0 then raise exception 'Legacy table permissions bypass verification for %',v_type; end if;
      execute format('delete from public.%I where id=$1',v_type) using v_id;
      get diagnostics v_counts = row_count;
      if v_counts<>0 then raise exception 'Legacy table permissions allow unverified deletion for %',v_type; end if;
    exception when insufficient_privilege then null; end;

    perform set_config('request.jwt.claim.sub',current_setting('test.other'),true);
    if exists(select 1 from public.listing_owner_claims where id=v_claim) then raise exception 'Other user can read private evidence'; end if;
    v_competing := public.request_listing_ownership(v_type,v_id,'https://example.org/other','Competing ownership evidence, rollback only.');
    perform set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
    perform public.review_listing_ownership(v_claim,'verified','Independently checked official contact, rollback test.');
    v_denied := false;
    begin perform public.review_listing_ownership(v_competing,'verified','Competing approval must fail.');
    exception when others then v_denied := true; end;
    if not v_denied then raise exception 'Two owners verified for one listing'; end if;
    perform public.review_listing_ownership(v_competing,'rejected','Competing claim rejected in rollback test.');

    perform set_config('request.jwt.claim.sub',current_setting('test.other'),true);
    begin
      perform public.get_owned_listing(v_claim);
      raise exception 'Other member can load owner editor';
    exception when insufficient_privilege then null; end;
    begin
      perform public.update_owned_listing(v_claim,'{"description":"Wrong owner"}',now());
      raise exception 'Other member can save owner edits';
    exception when insufficient_privilege then null; end;

    perform set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
    v_listing := public.get_owned_listing(v_claim);
    begin
      execute format('update public.%I set description=''Verified direct table bypass'' where id=$1',v_type) using v_id;
      get diagnostics v_counts = row_count;
      if v_counts<>0 then raise exception 'Owner can bypass field allowlist through table update'; end if;
    exception when insufficient_privilege then null; end;
    foreach v_bad in array array['{"status":"active"}'::jsonb,'{"created_by":"00000000-0000-0000-0000-000000000001"}',
      '{"id":"00000000-0000-0000-0000-000000000001"}','{"verified":true}','{"organization_id":null}',
      '{"website":"javascript:alert(1)"}','{"description":{"html":"bad"}}','{}','[]'] loop
      v_denied := false;
      begin perform public.update_owned_listing(v_claim,v_bad,(v_listing->>'updated_at')::timestamptz);
      exception when others then v_denied := true; end;
      if not v_denied then raise exception 'Unsafe update accepted: %',v_bad; end if;
    end loop;
    v_saved := public.update_owned_listing(v_claim,'{"description":"Verified owner integration check. Rolled back."}',(v_listing->>'updated_at')::timestamptz);
    if v_saved#>>'{values,description}' <> 'Verified owner integration check. Rolled back.' then raise exception 'Owner edit not saved'; end if;
    select count(*) into v_counts from public.listing_owner_audit where claim_id=v_claim and action='updated';
    if v_counts<>1 then raise exception 'Owner update missing audit record'; end if;
    begin
      perform public.update_owned_listing(v_claim,'{"description":"Stale overwrite"}',(v_listing->>'updated_at')::timestamptz);
      raise exception 'Stale edit silently overwrote content';
    exception when serialization_failure then null; end;

    perform set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
    perform public.review_listing_ownership(v_claim,'revoked','Owner access revoked in rollback test.');
    perform set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
    begin
      perform public.update_owned_listing(v_claim,'{"description":"Revoked overwrite"}',(v_saved->>'updated_at')::timestamptz);
      raise exception 'Revoked owner can still save';
    exception when insufficient_privilege then null; end;
    v_denied := false;
    begin perform public.request_listing_ownership(v_type,v_id,'https://example.org/team','Revoked account cannot reopen claim.');
    exception when others then v_denied := true; end;
    if not v_denied then raise exception 'Revoked access can be reopened without support'; end if;

    perform set_config('request.jwt.claim.sub',current_setting('test.other'),true);
    v_competing := public.request_listing_ownership(v_type,v_id,'https://example.org/other','Rejected account may submit corrected evidence.');
    perform public.withdraw_listing_ownership(v_competing);
    if not exists(select 1 from public.listing_owner_claims where id=v_competing and status='withdrawn') then raise exception 'Claim not withdrawn'; end if;
    raise notice 'PASS: % request, RLS, review, competing claim, edit, validation, conflict, audit, revocation, withdrawal',v_type;
  end loop;

  -- Even staff must obtain independent review for their own ownership request.
  perform set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
  v_claim := public.request_listing_ownership('venues',(current_setting('test.targets')::jsonb->>'venues')::uuid,
    'https://example.org/admin','Admin ownership still requires independent review.');
  begin
    perform public.review_listing_ownership(v_claim,'verified','Self approval must be denied.');
    raise exception 'Admin approved own claim';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS: admin self-approval denied';
end;
$$;
rollback;
