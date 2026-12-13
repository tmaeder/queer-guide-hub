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
