-- Checks for the listing_claim_invitations migration. Run by supabase/tests/isolated/run_listing_owner_management.py.

do $$begin
  if public.listing_claim_mask_email('Info@Test-Venue.example') <> 'i***@test-venue.example' then
    raise exception 'mask wrong: %', public.listing_claim_mask_email('Info@Test-Venue.example'); end if;
  if public.listing_claim_mask_email('a@b.example') <> 'a***@b.example' then raise exception 'short mask wrong'; end if;
  if public.listing_claim_mask_email('nope') is not null then raise exception 'mask of a non-email should be null'; end if;
end$$;

begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb; v_text text; v_token text; v_hash text;begin
  r := public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
  if r->>'masked_email' <> 'i***@test-venue.example' then raise exception 'masked email %', r; end if;
  if r ? 'token' then raise exception 'raw token returned to the caller'; end if;
  select payload->>'text' into v_text from public.test_email_log where template='listing_claim_code';
  if v_text is null then raise exception 'no code email queued'; end if;
  v_token := substring(v_text from '/claim/([0-9a-f]{64})');
  if v_token is null then raise exception 'no token link in email text: %', v_text; end if;
  select token_hash into v_hash from public.listing_claim_invitations where requested_by='00000000-0000-0000-0000-000000000001';
  if v_hash <> encode(sha256(convert_to(v_token,'UTF8')),'hex') then raise exception 'stored hash is not sha256 of the token'; end if;
  if exists(select 1 from public.listing_claim_invitations where token_hash = v_token) then raise exception 'raw token stored'; end if;
  if (select recipient from public.test_email_log where template='listing_claim_code') <> 'info@test-venue.example' then
    raise exception 'code email not sent to the normalised listed address'; end if;
end$$;
-- Rate limit: three per user per day.
do $$declare i int;begin
  for i in 1..2 loop perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001'); end loop;
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'fourth link in a day was allowed';
  exception when others then if sqlerrm not like '%Too many%' then raise; end if; end;
end$$;
-- No published email.
do $$begin
  begin
    perform public.request_listing_claim_code('organizations','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent for a listing with no email';
  exception when invalid_parameter_value then null; end;
end$$;
-- Events are not supported.
do $$begin
  begin
    perform public.request_listing_claim_code('events','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent for an event';
  exception when invalid_parameter_value then null; end;
end$$;
rollback;

-- Anonymous callers cannot request; the table is closed to clients.
do $$begin
  if has_function_privilege('anon','public.request_listing_claim_code(text,uuid)','execute')
    or has_table_privilege('authenticated','public.listing_claim_invitations','insert')
    or has_table_privilege('anon','public.listing_claim_invitations','select') then
    raise exception 'invitation privileges leaked'; end if;
end$$;

-- Accept: trustworthy listed address -> verified; anon read shows the listing.
begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role anon;
do $$declare r jsonb;begin
  r := public.get_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'sent' or r->>'listing_name' <> 'Test venue' or r->>'masked_email' <> 'i***@test-venue.example' then
    raise exception 'anon read wrong: %', r; end if;
  if r ? 'email' then raise exception 'anon read exposes the full email'; end if;
  if public.get_listing_claim_invitation(repeat('0',64))->>'status' <> 'invalid' then raise exception 'unknown token not invalid'; end if;
end$$;
reset role;
set local role authenticated;
-- Another account cannot use a self-service link.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin
    perform public.accept_listing_claim_invitation(current_setting('test.token'));
    raise exception 'another account accepted a self-service link';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'verified' then raise exception 'trusted listed email not verified: %', r; end if;
  perform public.get_owned_listing((r->>'claim_id')::uuid);
  if not exists(select 1 from public.listing_owner_audit where claim_id=(r->>'claim_id')::uuid and action='verified_by_listed_email') then
    raise exception 'accept not audited'; end if;
  begin
    perform public.accept_listing_claim_invitation(current_setting('test.token'));
    raise exception 'token accepted twice';
  exception when others then if sqlerrm not like '%no longer valid%' then raise; end if; end;
end$$;
rollback;

-- Accept: freemail listed address -> pending with the reason.
begin;
delete from public.test_email_log;
update public.hotels set website='https://test-hotel.example/' where slug='test-hotel';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('hotels','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role authenticated;
do $$declare r jsonb; v_notes text;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'pending' then raise exception 'freemail listed email verified instantly: %', r; end if;
  select evidence_notes into v_notes from public.listing_owner_claims where id=(r->>'claim_id')::uuid;
  if v_notes not like '%frontdesk@gmail.com%' then raise exception 'notes do not name the listed email: %', v_notes; end if;
end$$;
rollback;

-- Listing email changed recently -> pending even with a matching domain.
begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
insert into public.content_revisions(source_table, source_id, changed_fields, created_at)
  values ('venues','10000000-0000-0000-0000-000000000001', array['email'], now() - interval '2 days');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role authenticated;
do $$declare r jsonb;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'pending' then raise exception 'recently changed listing email verified instantly: %', r; end if;
end$$;
rollback;

-- Expired and declined links.
begin;
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
update public.listing_claim_invitations set expires_at = now() - interval '1 minute';
set local role anon;
do $$begin
  if public.get_listing_claim_invitation(current_setting('test.token'))->>'status' <> 'expired' then raise exception 'expired link not reported'; end if;
end$$;
reset role;
set local role authenticated;
do $$begin
  begin
    perform public.accept_listing_claim_invitation(current_setting('test.token'));
    raise exception 'expired link accepted';
  exception when others then if sqlerrm not like '%no longer valid%' then raise; end if; end;
end$$;
reset role;
update public.listing_claim_invitations set expires_at = now() + interval '1 hour';
set local role anon;
do $$begin
  if public.decline_listing_claim_invitation(current_setting('test.token'))->>'status' <> 'declined' then raise exception 'decline failed'; end if;
end$$;
reset role;
set local role authenticated;
do $$begin
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent to an address that declined';
  exception when others then if sqlerrm not like '%asked us not to send%' then raise; end if; end;
end$$;
rollback;

do $$begin
  if not has_function_privilege('anon','public.get_listing_claim_invitation(text)','execute')
    or not has_function_privilege('anon','public.decline_listing_claim_invitation(text)','execute')
    or has_function_privilege('anon','public.accept_listing_claim_invitation(text)','execute') then
    raise exception 'invitation RPC grants wrong'; end if;
end$$;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb;begin
  r := public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001');
  if r->>'listed_email_masked' <> 'i***@test-venue.example' or (r->>'code_available')::boolean is not true then
    raise exception 'options missing listed email: %', r; end if;
  if r ? 'domain_match' is false or r ? 'domain_instant' is false then raise exception 'options lost PR 1 keys: %', r; end if;
  r := public.listing_ownership_options('organizations','10000000-0000-0000-0000-000000000001');
  if (r->>'code_available')::boolean or r->>'listed_email_masked' is not null then
    raise exception 'options offered a link for a listing without email: %', r; end if;
end$$;
rollback;

-- Review round: safety-gated listings get no links and do not reveal the address.
begin;
update public.venues set safety_gated=true where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb;begin
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent for a safety-gated listing';
  exception when invalid_parameter_value then if sqlerrm not like '%not available for this listing%' then raise; end if; end;
  r := public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001');
  if (r->>'code_available')::boolean or r->>'listed_email_masked' is not null then
    raise exception 'options reveal a gated listing address: %', r; end if;
end$$;
rollback;

-- code_available is false with a verified owner or after the address declined.
begin;
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','x@example.org','Test venue','https://example.org','twenty characters of evidence here','verified');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'code_available')::boolean then
    raise exception 'code offered for an owned listing'; end if;
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent for an owned listing';
  exception when others then if sqlerrm not like '%verified owner%' then raise; end if; end;
end$$;
rollback;
begin;
insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,status,responded_at,expires_at)
  values('venues','10000000-0000-0000-0000-000000000001','info@test-venue.example','self_service','h1','declined',now(),now()+interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'code_available')::boolean then
    raise exception 'code offered to an address that declined'; end if;
end$$;
rollback;

-- Mask accepts one address only.
do $$begin
  if public.listing_claim_mask_email('info@a.com;x@b.com') is not null
    or public.listing_claim_mask_email('info@a.com,x@b.com') is not null
    or public.listing_claim_mask_email('Info <info@a.com>') is not null
    or public.listing_claim_mask_email('info@a.com x@b.com') is not null
    or public.listing_claim_mask_email('"a"@b.com') is not null then
    raise exception 'mask accepted more than one address'; end if;
end$$;

-- Per-listing cap (three accounts, then a fourth request by an account under its own cap).
begin;
set local role authenticated;
do $$declare u text;begin
  foreach u in array array['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003'] loop
    perform set_config('request.jwt.claim.sub',u,true);
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'fourth link for one listing was allowed';
  exception when others then if sqlerrm not like '%for this listing%' then raise; end if; end;
end$$;
rollback;

-- Per-address cap across listings.
begin;
update public.organizations set email='info@test-venue.example' where slug='test-org';
set local role authenticated;
do $$declare u text;begin
  foreach u in array array['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003'] loop
    perform set_config('request.jwt.claim.sub',u,true);
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  begin
    perform public.request_listing_claim_code('organizations','10000000-0000-0000-0000-000000000001');
    raise exception 'fourth link to one address was allowed';
  exception when others then if sqlerrm not like '%to this address%' then raise; end if; end;
end$$;
rollback;

-- A rejected claimant is refused at request.
begin;
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','x@example.org','Test venue','https://example.org','twenty characters of evidence here','rejected');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin
    perform public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'link sent to a rejected claimant';
  exception when others then if sqlerrm not like '%declined or revoked%' then raise; end if; end;
end$$;
rollback;

-- Email text: escaping, one-line subject, password sentence.
begin;
delete from public.test_email_log;
update public.venues set name=E'<b>X</b>\nY' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
do $$declare p jsonb;begin
  select payload into p from public.test_email_log where template='listing_claim_code';
  if p->>'html' not like '%&lt;b&gt;X&lt;/b&gt;%' or p->>'html' like '%<b>X</b>%' then raise exception 'html not escaped: %', p->>'html'; end if;
  if p->>'subject' like '%'||E'\n'||'%' then raise exception 'subject has a newline'; end if;
  if p->>'html' not like '%never asks for your password%' or p->>'text' not like '%never asks for your password%' then
    raise exception 'password sentence missing'; end if;
end$$;
rollback;

-- Accept: owner appeared after the request -> pending; listing email changed -> refused; unpublished -> invalid.
begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','x@example.org','Test venue','https://example.org','twenty characters of evidence here','verified');
set local role authenticated;
do $$declare r jsonb; v_notes text;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  select evidence_notes into v_notes from public.listing_owner_claims where id=(r->>'claim_id')::uuid;
  if r->>'status' <> 'pending' or v_notes not like '%verified owner%' then raise exception 'owner appeared but claim not pending: % %', r, v_notes; end if;
end$$;
rollback;
begin;
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
update public.venues set email='other@test-venue.example' where slug='test-venue';
set local role authenticated;
do $$begin
  begin
    perform public.accept_listing_claim_invitation(current_setting('test.token'));
    raise exception 'accepted after the listing email changed';
  exception when others then if sqlerrm not like '%changed%' then raise; end if; end;
end$$;
reset role;
update public.venues set email='Info@Test-Venue.example', archived_at=now() where slug='test-venue';
set local role anon;
do $$begin
  if public.get_listing_claim_invitation(current_setting('test.token'))->>'status' <> 'invalid' then
    raise exception 'unpublished listing not invalid'; end if;
end$$;
rollback;

-- Accept keeps a manual claim's evidence and records it in the audit.
begin;
delete from public.test_email_log;
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_ownership('venues','10000000-0000-0000-0000-000000000001','https://example.org/my-evidence','I run this venue, here is my manual evidence.');
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role authenticated;
do $$declare r jsonb; c public.listing_owner_claims; a jsonb;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  select * into c from public.listing_owner_claims where id=(r->>'claim_id')::uuid;
  if c.evidence_url <> 'https://example.org/my-evidence' or c.evidence_notes not like '%my manual evidence%'
     or c.evidence_notes not like '%listed email%' then
    raise exception 'manual evidence lost: % %', c.evidence_url, c.evidence_notes; end if;
  select changes into a from public.listing_owner_audit where claim_id=c.id and action like '%listed_email' order by created_at desc limit 1;
  if a->>'previous_evidence_url' is distinct from 'https://example.org/my-evidence'
     or a->>'previous_evidence_notes' not like '%my manual evidence%' then
    raise exception 'audit lacks previous evidence: %', a; end if;
end$$;
rollback;

-- Accept: the 20-pending cap holds for a new claim.
begin;
delete from public.test_email_log;
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes)
  select 'venues', gen_random_uuid(), '00000000-0000-0000-0000-000000000002','x@example.org','X','https://example.org','twenty characters of evidence here' from generate_series(1,20);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
select public.request_listing_claim_code('hotels','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
set local role authenticated;
do $$begin
  begin
    perform public.accept_listing_claim_invitation(current_setting('test.token'));
    raise exception 'accept bypassed the pending cap';
  exception when others then if sqlerrm not like '%pending claims%' then raise; end if; end;
end$$;
rollback;

-- Accept by the verified owner is a no-op success.
begin;
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'), true);
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','x@example.org','Test venue','https://example.org','twenty characters of evidence here','verified');
set local role authenticated;
do $$declare r jsonb;begin
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'verified' or r->>'claim_id' is null then raise exception 'owner accept wrong: %', r; end if;
  if (select status from public.listing_claim_invitations limit 1) <> 'claimed' then raise exception 'invitation not marked claimed'; end if;
end$$;
rollback;
