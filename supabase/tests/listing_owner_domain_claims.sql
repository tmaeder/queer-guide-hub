-- Checks for the listing_owner_domain_claims migration. Run by supabase/tests/isolated/run_listing_owner_management.py.

do $$
declare r record;
begin
  for r in select * from (values
    ('info@barxy.ch',         'https://www.barxy.ch/',          true,  'same domain, www stripped'),
    ('INFO@BarXY.ch',         'barxy.ch',                       true,  'case and missing scheme'),
    ('info@barxy.ch',         'https://shop.barxy.ch/de?a=1',   true,  'website on a subdomain'),
    ('team@mail.barxy.ch',    'https://barxy.ch',               true,  'email on a subdomain'),
    ('info@barxy.ch',         'https://barxy.com',              false, 'different TLD'),
    ('info@notbarxy.ch',      'https://barxy.ch',               false, 'suffix without a dot'),
    ('someone@gmail.com',     'https://gmail.com',              false, 'freemail never matches'),
    ('info@barxy.ch',         null,                             false, 'no website'),
    ('info@barxy.ch',         '',                               false, 'blank website'),
    ('not-an-email',          'https://barxy.ch',               false, 'no @'),
    ('info@barxy.ch',         'https://user@barxy.ch:8080/x',   true,  'userinfo and port stripped')
  ) as t(email, website, expected, label) loop
    if public.listing_claim_domain_matches(r.email, r.website) is distinct from r.expected then
      raise exception 'listing_claim_domain_matches(%, %) should be % (%)', r.email, r.website, r.expected, r.label;
    end if;
  end loop;
  if public.listing_claim_website_host('https://WWW.Example.org/path') <> 'example.org' then
    raise exception 'listing_claim_website_host did not normalise';
  end if;
end;
$$;

begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update auth.users set email='someone@gmail.com' where id='00000000-0000-0000-0000-000000000002';
set local role authenticated;

-- Options: true only for a matching confirmed account on a supported type.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'domain_match')::boolean is not true then
    raise exception 'options should offer domain match on the matching venue'; end if;
  if (public.listing_ownership_options('hotels','10000000-0000-0000-0000-000000000001')->>'domain_match')::boolean then
    raise exception 'options offered domain match on a non-matching hotel'; end if;
  if (public.listing_ownership_options('events','10000000-0000-0000-0000-000000000001')->>'domain_match')::boolean then
    raise exception 'options offered domain match on an event'; end if;
  if (public.listing_ownership_options('venues','99999999-0000-0000-0000-000000000001')->>'domain_match')::boolean then
    raise exception 'options offered domain match on a missing listing'; end if;
end$$;

-- Non-matching account is refused.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'freemail account verified by domain';
  exception when insufficient_privilege then null; end;
end$$;

-- Matching account becomes the verified owner and can edit.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid; v_status text;begin
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  select status into v_status from public.listing_owner_claims where id=v_claim;
  if v_status <> 'verified' then raise exception 'domain claim status is %', v_status; end if;
  perform public.get_owned_listing(v_claim);
  if not exists(select 1 from public.listing_owner_audit where claim_id=v_claim and action='verified_by_domain') then
    raise exception 'domain claim not audited'; end if;
end$$;

-- A second matching account cannot take an owned listing.
reset role;
update auth.users set email='other@test-venue.example' where id='00000000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'second owner verified by domain';
  exception when others then
    if sqlerrm not like '%already has a verified owner%' then raise; end if;
  end;
end$$;

-- Events are not eligible even with a matching domain.
reset role;
update public.events set website='https://test-venue.example' where slug='test-event';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('events','10000000-0000-0000-0000-000000000001');
    raise exception 'event verified by domain';
  exception when invalid_parameter_value then null; end;
end$$;
rollback;

do $$begin
  if has_function_privilege('anon','public.claim_listing_by_email_domain(text,uuid)','execute')
    or has_function_privilege('anon','public.listing_ownership_options(text,uuid)','execute')
    or has_function_privilege('authenticated','public.listing_claim_domain_matches(text,text)','execute') then
    raise exception 'domain-claim privileges leaked';
  end if;
end$$;

begin;
delete from public.test_email_log;
insert into public.profiles(user_id) values ('00000000-0000-0000-0000-000000000001') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid;begin
  v_claim := public.request_listing_ownership('organizations','10000000-0000-0000-0000-000000000001',
    'https://example.org/team','Status email check, rolled back.');
  perform set_config('test.status_claim', v_claim::text, true);
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.review_listing_ownership(current_setting('test.status_claim')::uuid,'rejected','Evidence <b>does not</b> name the claimant.');
reset role;
do $$declare v_rows int; v_html text;begin
  select count(*) into v_rows from public.test_email_log where template='listing_claim_status';
  if v_rows <> 2 then raise exception 'expected 2 status emails (pending, rejected), got %', v_rows; end if;
  select payload->>'html' into v_html from public.test_email_log where key like '%:rejected:%';
  if v_html is null or v_html not like '%&lt;b&gt;does not&lt;/b&gt;%' then
    raise exception 'review notes not HTML-escaped: %', v_html; end if;
  if exists(select 1 from public.test_email_log where user_id is distinct from '00000000-0000-0000-0000-000000000001') then
    raise exception 'status email addressed to someone other than the claimant'; end if;
end$$;

-- Test accounts get nothing.
delete from public.test_email_log;
update public.profiles set is_test_account = true where user_id='00000000-0000-0000-0000-000000000001';
update public.listing_owner_claims set status='pending' where id=current_setting('test.status_claim')::uuid;
do $$begin
  if exists(select 1 from public.test_email_log) then raise exception 'test account received a status email'; end if;
end$$;
rollback;
