-- Checks for the listing_claim_website_proof migration. Run by supabase/tests/isolated/run_listing_owner_management.py.

-- Privileges: the code RPC is for signed-in members; the four service RPCs are service_role only; tables are closed.
do $$
declare f text;
begin
  if not has_function_privilege('authenticated','public.listing_claim_website_code(text,uuid)','execute')
     or has_function_privilege('anon','public.listing_claim_website_code(text,uuid)','execute') then
    raise exception 'listing_claim_website_code grants wrong'; end if;
  foreach f in array array[
    'public.verify_listing_claim_by_website(text,uuid,uuid,text,text)',
    'public.record_listing_claim_website_check(text,uuid,uuid,text)',
    'public.listing_claim_website_check_allowed(uuid,text,uuid)',
    'public.listing_claim_website_code_for(text,uuid,uuid)'] loop
    if has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') then
      raise exception '% is callable by clients', f; end if;
    if not has_function_privilege('service_role', f, 'execute') then raise exception '% not granted to service_role', f; end if;
  end loop;
  if has_table_privilege('authenticated','public.listing_claim_website_codes','select')
     or has_table_privilege('anon','public.listing_claim_website_codes','select')
     or has_table_privilege('authenticated','public.listing_claim_website_checks','select') then
    raise exception 'website proof tables readable by clients'; end if;
  if to_regprocedure('public.verify_listing_claim_by_website(text,uuid,uuid,text)') is not null
     or to_regprocedure('public.listing_claim_website_check_allowed(uuid)') is not null then
    raise exception 'an old service RPC signature remains'; end if;
  if not has_function_privilege('authenticated','public.listing_ownership_options(text,uuid)','execute')
     or has_function_privilege('anon','public.listing_ownership_options(text,uuid)','execute') then
    raise exception 'listing_ownership_options grants changed'; end if;
end$$;

-- The service RPCs refuse a signed-in caller even if a grant is added later.
begin;
grant execute on function public.verify_listing_claim_by_website(text,uuid,uuid,text,text),
  public.record_listing_claim_website_check(text,uuid,uuid,text),
  public.listing_claim_website_check_allowed(uuid,text,uuid),
  public.listing_claim_website_code_for(text,uuid,uuid) to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
-- a code exists, so only the caller check can refuse
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}',true);
do $$begin
  begin perform public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://test-venue.example/home');
    raise exception 'verify ran for an authenticated caller';
  exception when insufficient_privilege then null; end;
  begin perform public.record_listing_claim_website_check('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','not_found');
    raise exception 'record ran for an authenticated caller';
  exception when insufficient_privilege then null; end;
  begin perform public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000001','venues','10000000-0000-0000-0000-000000000001');
    raise exception 'check_allowed ran for an authenticated caller';
  exception when insufficient_privilege then null; end;
  begin perform public.listing_claim_website_code_for('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
    raise exception 'code_for ran for an authenticated caller';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claims','',true);
do $$begin
  begin perform public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://test-venue.example/home');
    raise exception 'verify ran for the authenticated role without claims';
  exception when insufficient_privilege then null; end;
  begin perform public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000001','venues','10000000-0000-0000-0000-000000000001');
    raise exception 'check_allowed ran for the authenticated role without claims';
  exception when insufficient_privilege then null; end;
end$$;
rollback;

-- Code: stable per user and listing, different between users, refused for unconfirmed accounts.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare a jsonb; b jsonb;begin
  a := public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
  b := public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
  if a->>'code' is distinct from b->>'code' then raise exception 'code not stable: % %', a, b; end if;
  if a->>'code' !~ '^qg-[0-9a-f]{24}$' then raise exception 'code shape: %', a; end if;
  if a->>'website' <> 'https://test-venue.example/home' then raise exception 'website: %', a; end if;
  if a->>'meta_tag' <> '<meta name="queerguide-verification" content="' || (a->>'code') || '">' then raise exception 'meta tag: %', a; end if;
  if a->>'well_known_url' <> 'https://test-venue.example/.well-known/queerguide-verification.txt' then raise exception 'file url: %', a; end if;
  perform set_config('test.code1', a->>'code', true);
end$$;
-- www stays in the file URL; http is upgraded.
do $$declare a jsonb;begin
  a := public.listing_claim_website_code('organizations','10000000-0000-0000-0000-000000000001');
  if a->>'well_known_url' <> 'https://www.test-org.example/.well-known/queerguide-verification.txt' then raise exception 'www file url: %', a; end if;
  a := public.listing_claim_website_code('hotels','10000000-0000-0000-0000-000000000001');
  if a->>'well_known_url' <> 'https://test-hotel.example/.well-known/queerguide-verification.txt' then raise exception 'http file url: %', a; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$declare a jsonb;begin
  a := public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
  if a->>'code' = current_setting('test.code1') then raise exception 'two users share a code'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin
  begin perform public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'unconfirmed account got a code';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','',true);
do $$begin
  begin perform public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'signed-out caller got a code';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin perform public.listing_claim_website_code('events','10000000-0000-0000-0000-000000000001');
    raise exception 'code for an event';
  exception when invalid_parameter_value then null; end;
end$$;
rollback;

-- Code refused: no website, gated, verified owner.
begin;
update public.venues set website=null where slug='test-venue';
update public.hotels set safety_gated=true where slug='test-hotel';
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('organizations','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','x@example.org','Test org','https://example.org','twenty characters of evidence here','verified');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin perform public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'code for a listing without a website';
  exception when invalid_parameter_value then null; end;
  begin perform public.listing_claim_website_code('hotels','10000000-0000-0000-0000-000000000001');
    raise exception 'code for a gated listing';
  exception when invalid_parameter_value then null; end;
  begin perform public.listing_claim_website_code('organizations','10000000-0000-0000-0000-000000000001');
    raise exception 'code for a listing with a verified owner';
  exception when others then if sqlerrm not like '%verified owner%' then raise; end if; end;
end$$;
rollback;

-- Verify (as service_role with JWT claims): a plain listing becomes verified; code row stamped; audit written.
begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
-- test-only: production service_role reads these tables; here it only needs them to assert
grant select on public.listing_owner_claims, public.listing_owner_audit, public.listing_claim_website_codes to service_role;
set local role service_role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$declare r jsonb; c public.listing_owner_claims; f jsonb;begin
  f := public.listing_claim_website_code_for('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
  if f->>'code' !~ '^qg-' or f->>'website' <> 'https://test-venue.example/' then raise exception 'code_for: %', f; end if;
  r := public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://test-venue.example/');
  if r->>'status' <> 'verified' or r->>'review_reason' is not null then raise exception 'plain listing not verified: %', r; end if;
  select * into c from public.listing_owner_claims where id=(r->>'claim_id')::uuid;
  if c.status <> 'verified' or c.evidence_url <> 'https://test-venue.example/'
     or c.evidence_notes not like '%Confirmed control of the listing website (meta)%' then
    raise exception 'claim row wrong: % % %', c.status, c.evidence_url, c.evidence_notes; end if;
  if not exists (select 1 from public.listing_owner_audit where claim_id=c.id and action='verified_by_website') then
    raise exception 'no verified_by_website audit'; end if;
  if (select check_result from public.listing_claim_website_codes where user_id='00000000-0000-0000-0000-000000000001') <> 'verified' then
    raise exception 'code row not stamped'; end if;
  begin perform public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','dns','https://test-venue.example/');
    raise exception 'unknown method accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','file','https://test-venue.example/');
    raise exception 'verified a user with no code';
  exception when no_data_found then null; end;
end$$;
rollback;

-- Verify: gated, recently changed website, existing owner -> pending with the reason.
begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
update public.venues set safety_gated=true where slug='test-venue';
do $$declare r jsonb; c public.listing_owner_claims;begin
  r := public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','file','https://test-venue.example/');
  if r->>'status' <> 'pending' or coalesce(r->>'review_reason','') not like '%high-risk%' then raise exception 'gated listing not pending: %', r; end if;
  select * into c from public.listing_owner_claims where id=(r->>'claim_id')::uuid;
  if c.evidence_notes not like '%high-risk%' or c.evidence_notes not like '%(file)%' then raise exception 'gated reason missing: %', c.evidence_notes; end if;
  if not exists (select 1 from public.listing_owner_audit where claim_id=c.id and action='requested_by_website') then
    raise exception 'no requested_by_website audit'; end if;
end$$;
rollback;

begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
insert into public.content_revisions(source_table,source_id,changed_fields) values('venues','10000000-0000-0000-0000-000000000001','{website}');
do $$declare r jsonb;begin
  r := public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://test-venue.example/');
  if r->>'status' <> 'pending' then raise exception 'recent website change not pending: %', r; end if;
  if (select evidence_notes from public.listing_owner_claims where id=(r->>'claim_id')::uuid) not like '%website changed recently%' then
    raise exception 'recent change reason missing'; end if;
end$$;
rollback;

begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','x@example.org','Test venue','https://example.org','twenty characters of evidence here','verified');
do $$declare r jsonb;begin
  r := public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://test-venue.example/');
  if r->>'status' <> 'pending' then raise exception 'existing owner did not force review: %', r; end if;
  if (select evidence_notes from public.listing_owner_claims where id=(r->>'claim_id')::uuid) not like '%already has a verified owner%' then
    raise exception 'owner reason missing'; end if;
end$$;
rollback;

-- Verify keeps a pending manual claim's evidence.
begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_ownership('venues','10000000-0000-0000-0000-000000000001','https://example.org/my-evidence','I run this venue, here is my manual evidence.');
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
do $$declare r jsonb; c public.listing_owner_claims;begin
  r := public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','file','https://test-venue.example/');
  select * into c from public.listing_owner_claims where id=(r->>'claim_id')::uuid;
  if c.status <> 'verified' or c.evidence_url <> 'https://example.org/my-evidence'
     or c.evidence_notes not like '%my manual evidence%' or c.evidence_notes not like '%listing website (file)%' then
    raise exception 'manual evidence not kept: % % %', c.status, c.evidence_url, c.evidence_notes; end if;
end$$;
rollback;

-- A rejected claimant stays refused, by verify and by the code RPC.
begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','x@example.org','Test venue','https://example.org','twenty characters of evidence here','rejected');
do $$begin
  begin perform public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://test-venue.example/');
    raise exception 'rejected claimant verified by website';
  exception when others then if sqlerrm not like '%declined or revoked%' then raise; end if; end;
end$$;
set local role authenticated;
do $$begin
  begin perform public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'rejected claimant got a code';
  exception when others then if sqlerrm not like '%declined or revoked%' then raise; end if; end;
end$$;
rollback;

-- The 20-pending cap holds for a new pending claim.
begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes)
  select 'venues', gen_random_uuid(), '00000000-0000-0000-0000-000000000002','x@example.org','X','https://example.org','twenty characters of evidence here' from generate_series(1,20);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
update public.venues set safety_gated=true where slug='test-venue';
do $$begin
  begin perform public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','meta','https://test-venue.example/');
    raise exception 'website proof bypassed the pending cap';
  exception when others then if sqlerrm not like '%pending claims%' then raise; end if; end;
end$$;
rollback;

-- Rate limit: 10 checks per user per hour; failed checks are recorded on the code row.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
do $$declare i int;begin
  for i in 1..10 loop
    if not public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000001','venues','10000000-0000-0000-0000-000000000001') then raise exception 'check % refused', i; end if;
  end loop;
  if public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000001','venues','10000000-0000-0000-0000-000000000001') then raise exception 'eleventh check allowed'; end if;
  if not public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000002','venues','10000000-0000-0000-0000-000000000001') then raise exception 'other user limited'; end if;
  perform public.record_listing_claim_website_check('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','not_found');
  if (select check_result from public.listing_claim_website_codes where user_id='00000000-0000-0000-0000-000000000001') <> 'not_found' then
    raise exception 'failed check not recorded'; end if;
  begin perform public.record_listing_claim_website_check('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','verified');
    raise exception 'record accepted a success result';
  exception when invalid_parameter_value then null; end;
end$$;
set local role authenticated;
do $$declare a jsonb;begin
  a := public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
  if a->'last_check'->>'result' is distinct from 'not_found' then raise exception 'last check not returned: %', a; end if;
end$$;
rollback;

-- Options: website_proof_available, keeping the existing keys.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare o jsonb;begin
  o := public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001');
  if not (o ? 'domain_match' and o ? 'domain_instant' and o ? 'listed_email_masked' and o ? 'code_available') then
    raise exception 'existing option keys lost: %', o; end if;
  if (o->>'website_proof_available')::boolean is not true then raise exception 'website proof not offered: %', o; end if;
  o := public.listing_ownership_options('events','10000000-0000-0000-0000-000000000001');
  if (o->>'website_proof_available')::boolean is not false then raise exception 'website proof for events: %', o; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'website_proof_available')::boolean is not false then
    raise exception 'website proof offered to an unconfirmed account'; end if;
end$$;
reset role;
update public.venues set safety_gated=true where slug='test-venue';
update public.organizations set website=null where slug='test-org';
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('hotels','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','x@example.org','Test hotel','https://example.org','twenty characters of evidence here','verified');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'website_proof_available')::boolean is not false then
    raise exception 'website proof offered for a gated listing'; end if;
  if (public.listing_ownership_options('organizations','10000000-0000-0000-0000-000000000001')->>'website_proof_available')::boolean is not false then
    raise exception 'website proof offered without a website'; end if;
  if (public.listing_ownership_options('hotels','10000000-0000-0000-0000-000000000001')->>'website_proof_available')::boolean is not false then
    raise exception 'website proof offered with a verified owner'; end if;
end$$;
rollback;

-- Shared platforms: one list, subdomains included.
do $$begin
  if not public.listing_claim_shared_platform_host('www.facebook.com') or not public.listing_claim_shared_platform_host('linktr.ee')
     or not public.listing_claim_shared_platform_host('queer-bar.wixsite.com') or not public.listing_claim_shared_platform_host('someone.github.io')
     or not public.listing_claim_shared_platform_host('sites.google.com') or not public.listing_claim_shared_platform_host('shop.myshopify.com')
     or not public.listing_claim_shared_platform_host('x.notion.site') then
    raise exception 'shared platform not recognised'; end if;
  if public.listing_claim_shared_platform_host('test-venue.example') or public.listing_claim_shared_platform_host('notgithub.io')
     or public.listing_claim_shared_platform_host('google.com') or public.listing_claim_shared_platform_host('facebook.com.evil.example') then
    raise exception 'own domain taken for a shared platform'; end if;
end$$;

-- Website on a shared platform or with a backslash: no website proof offered, no code.
begin;
update public.venues set website='https://www.instagram.com/testvenue' where slug='test-venue';
update public.hotels set website='https://test-hotel.example\@evil.example/' where slug='test-hotel';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'website_proof_available')::boolean is not false then
    raise exception 'website proof offered on a shared platform'; end if;
  if (public.listing_ownership_options('hotels','10000000-0000-0000-0000-000000000001')->>'website_proof_available')::boolean is not false then
    raise exception 'website proof offered for a website with a backslash'; end if;
  begin perform public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'code issued for a shared platform';
  exception when invalid_parameter_value then null; end;
  begin perform public.listing_claim_website_code('hotels','10000000-0000-0000-0000-000000000001');
    raise exception 'code issued for a website with a backslash';
  exception when invalid_parameter_value then null; end;
end$$;
rollback;

-- A page on a shared host: offered, but the code says it needs review and verify keeps it pending.
begin;
update public.venues set website='https://uzh.example/queer-students' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare a jsonb;begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'website_proof_available')::boolean is not true then
    raise exception 'website proof not offered for a page'; end if;
  a := public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
  if (a->>'needs_review')::boolean is not true then raise exception 'page not flagged for review: %', a; end if;
  if a->>'well_known_url' <> 'https://uzh.example/.well-known/queerguide-verification.txt' then raise exception 'file url: %', a; end if;
  a := public.listing_claim_website_code('organizations','10000000-0000-0000-0000-000000000001');
  if (a->>'needs_review')::boolean is not false then raise exception 'root website flagged for review: %', a; end if;
end$$;
reset role;
do $$declare r jsonb;begin
  r := public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','file','https://uzh.example/queer-students');
  if r->>'status' <> 'pending' or coalesce(r->>'review_reason','') not like '%shared host%' then raise exception 'shared host verified: %', r; end if;
end$$;
rollback;

-- A website that moved onto a shared platform after the code was issued: pending.
begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
update public.venues set website='https://testvenue.wixsite.com/' where slug='test-venue';
do $$declare r jsonb;begin
  r := public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://testvenue.wixsite.com/');
  if r->>'status' <> 'pending' or coalesce(r->>'review_reason','') not like '%shared platform%' then raise exception 'shared platform verified: %', r; end if;
end$$;
rollback;

-- The website checked must still be the listing's website.
begin;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.listing_claim_website_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
do $$begin
  begin perform public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta','https://attacker.example/');
    raise exception 'verified against a different website';
  exception when others then if sqlerrm not like '%website changed%' then raise; end if; end;
  if exists (select 1 from public.listing_owner_claims where user_id='00000000-0000-0000-0000-000000000001') then
    raise exception 'claim written for a different website'; end if;
  -- trailing whitespace and case do not matter
  if public.verify_listing_claim_by_website('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','meta',' HTTPS://Test-Venue.example/ ')->>'status' <> 'verified' then
    raise exception 'normalised website refused'; end if;
end$$;
rollback;

-- Per-listing cap: 20 checks per listing per hour across accounts.
begin;
do $$declare i int;begin
  for i in 1..10 loop
    perform public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000001','venues','10000000-0000-0000-0000-000000000001');
    perform public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000002','venues','10000000-0000-0000-0000-000000000001');
  end loop;
  if public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000003','venues','10000000-0000-0000-0000-000000000001') then
    raise exception 'twenty-first check on one listing allowed'; end if;
  if not public.listing_claim_website_check_allowed('00000000-0000-0000-0000-000000000003','hotels','10000000-0000-0000-0000-000000000001') then
    raise exception 'other listing limited'; end if;
end$$;
rollback;
