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
    ('info@barxy.ch',         'https://user@barxy.ch:8080/x',   true,  'userinfo and port stripped'),
    ('a@b@barxy.ch',          'https://barxy.ch',               true,  'domain is the part after the last @'),
    ('x@co.uk',               'https://barxy.co.uk',            true,  'accepted: registries own co.uk mailboxes'),
    ('x@gmx.com',             'https://gmx.com',                false, 'freemail gmx.com'),
    ('x@pm.me',               'https://pm.me',                  false, 'freemail pm.me'),
    ('x@comcast.net',         'https://comcast.net',            false, 'freemail comcast.net')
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
update public.venues set website='https://test-venue.example/' where slug='test-venue';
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

-- Root-website helper.
do $$
declare r record;
begin
  for r in select * from (values
    ('https://uzh.ch', true), ('https://uzh.ch/', true), ('https://uzh.ch/de', true), ('https://www.uzh.ch/en-gb/', true),
    ('https://uzh.ch/?x=1', false), ('https://uzh.ch/#a', false), ('uzh.ch/de?x=1', false),
    ('https://uzh.ch/?page_id=queer', false), ('https://uzh.ch/#/queer-students', false), ('https://queer\@uzh.ch', false), ('https://uzh.ch:8080', true),
    ('https://uzh.ch/queer-students', false), ('https://uzh.ch/de/queer', false), ('https://uzh.ch/index.html', false),
    (null, false), ('', false)
  ) as t(website, expected) loop
    if public.listing_claim_website_is_root(r.website) is distinct from r.expected then
      raise exception 'listing_claim_website_is_root(%) should be %', r.website, r.expected;
    end if;
  end loop;
end;
$$;

-- A page on a shared host (path website) is a domain match but needs review.
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://test-venue.example/queer' where slug='test-venue';
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid; v_status text; v_notes text; v_opts jsonb;begin
  v_opts := public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001');
  if (v_opts->>'domain_match')::boolean is not true or (v_opts->>'domain_instant')::boolean is not false then
    raise exception 'path website: options should be match=true instant=false, got %', v_opts; end if;
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  select status, evidence_notes into v_status, v_notes from public.listing_owner_claims where id=v_claim;
  if v_status <> 'pending' then raise exception 'path website claim should be pending, got %', v_status; end if;
  if v_notes not like '%shared host%' then raise exception 'pending notes lack the reason: %', v_notes; end if;
  if (select reviewed_at from public.listing_owner_claims where id=v_claim) is not null then
    raise exception 'pending domain claim has reviewed_at'; end if;
  if not exists(select 1 from public.listing_owner_audit where claim_id=v_claim and action='requested_by_domain') then
    raise exception 'pending domain claim not audited'; end if;
  begin perform public.get_owned_listing(v_claim); raise exception 'pending claim could edit';
  exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
  if not exists(select 1 from public.test_email_log where key like '%:pending:%') then
    raise exception 'pending domain claim sent no status email'; end if;
end$$;
rollback;

-- Positive control: root website, no gate, no recent change -> instant, and the claimant is emailed.
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://www.test-venue.example/de/' where slug='test-venue';
insert into public.content_revisions(source_table,source_id,changed_fields,created_at)
  values('venues','10000000-0000-0000-0000-000000000001',array['website'],now()-interval '40 days'),
        ('venues','10000000-0000-0000-0000-000000000001',array['description'],now()-interval '1 day');
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid;begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'domain_instant')::boolean is not true then
    raise exception 'root website should be instant'; end if;
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  if (select status from public.listing_owner_claims where id=v_claim) <> 'verified' then
    raise exception 'root website claim should be verified'; end if;
end$$;
reset role;
do $$begin
  if not exists(select 1 from public.test_email_log where key like '%:verified:%' and template='listing_claim_status') then
    raise exception 'verified domain claim sent no status email'; end if;
end$$;
rollback;

-- A safety-gated listing needs review.
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://test-venue.example', safety_gated=true where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid; v_notes text;begin
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  select evidence_notes into v_notes from public.listing_owner_claims where id=v_claim and status='pending';
  if v_notes is null or v_notes not like '%high-risk%' then raise exception 'gated listing was not held for review: %', v_notes; end if;
end$$;
rollback;

-- A website changed in the last 30 days needs review.
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://test-venue.example' where slug='test-venue';
insert into public.content_revisions(source_table,source_id,changed_fields,created_at)
  values('venues','10000000-0000-0000-0000-000000000001',array['name','website'],now()-interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid; v_notes text;begin
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  select evidence_notes into v_notes from public.listing_owner_claims where id=v_claim and status='pending';
  if v_notes is null or v_notes not like '%changed recently%' then raise exception 'recent website change was not held for review: %', v_notes; end if;
end$$;
rollback;

-- Intended: an admin decision (rejected) is not overridden by automation.
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://test-venue.example' where slug='test-venue';
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status,review_notes)
  values('venues','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','owner@test-venue.example','Test venue',
         'https://example.org/team','Earlier evidence that was declined.','rejected','Declined earlier.');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'rejected claimant was re-verified by domain';
  exception when others then
    if sqlerrm not like '%declined or revoked%' then raise; end if;
  end;
end$$;
rollback;

-- Unconfirmed account is refused.
begin;
update auth.users set email='someone@test-venue.example' where id='00000000-0000-0000-0000-000000000004';
update public.venues set website='https://test-venue.example' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'unconfirmed account claimed by domain';
  exception when insufficient_privilege then null; end;
end$$;
rollback;

-- A domain claim upgrades the user's own pending evidence claim to verified, and a pending path claim is not duplicated.
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://test-venue.example' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_a uuid; v_b uuid;begin
  v_a := public.request_listing_ownership('venues','10000000-0000-0000-0000-000000000001','https://example.org/team','Own evidence submitted before the domain claim.');
  v_b := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  if v_a <> v_b then raise exception 'domain claim created a second claim row'; end if;
  if (select status from public.listing_owner_claims where id=v_b) <> 'verified' then
    raise exception 'own pending claim not upgraded'; end if;
end$$;
reset role;
update public.listing_owner_claims set status='withdrawn';
update public.venues set website='https://test-venue.example/queer' where slug='test-venue';
set local role authenticated;
do $$declare v_a uuid; v_b uuid;begin
  v_a := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  v_b := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  if v_a <> v_b or (select count(*) from public.listing_owner_claims) <> 1 then raise exception 'repeat pending domain claim not idempotent'; end if;
end$$;
rollback;

-- A subdomain of the email domain is not the listing owner's own root: review.
begin;
update auth.users set email='info@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://queer.test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid; v_notes text;begin
  if (public.listing_ownership_options('venues','10000000-0000-0000-0000-000000000001')->>'domain_instant')::boolean is not false then
    raise exception 'subdomain website should not be instant'; end if;
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  select evidence_notes into v_notes from public.listing_owner_claims where id=v_claim and status='pending';
  if v_notes is null or v_notes not like '%subdomain of the email domain%' then
    raise exception 'subdomain website was not held for review: %', v_notes; end if;
end$$;
rollback;

-- An email on a subdomain of the website host stays instant.
begin;
update auth.users set email='team@mail.test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://test-venue.example/' where slug='test-venue';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid;begin
  v_claim := public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
  if (select status from public.listing_owner_claims where id=v_claim) <> 'verified' then
    raise exception 'email on a subdomain of the website host should be instant'; end if;
end$$;
rollback;

-- Revocation emails the claimant.
begin;
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid;begin
  v_claim := public.request_listing_ownership('organizations','10000000-0000-0000-0000-000000000001',
    'https://example.org/team','Revocation email check, rolled back.');
  perform set_config('test.revoke_claim', v_claim::text, true);
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.review_listing_ownership(current_setting('test.revoke_claim')::uuid,'verified','Looks right, approved.');
select public.review_listing_ownership(current_setting('test.revoke_claim')::uuid,'revoked','Access withdrawn after a complaint.');
reset role;
do $$begin
  if not exists(select 1 from public.test_email_log where key like '%:verified:%') then raise exception 'no verified status email'; end if;
  if not exists(select 1 from public.test_email_log where key like '%:revoked:%' and payload->>'subject' like 'Your access to Test org was removed') then
    raise exception 'revocation sent no status email'; end if;
end$$;
rollback;

-- Discreet notifications: no listing name and no review notes anywhere in the message.
begin;
delete from public.test_email_log;
insert into public.profiles(user_id, privacy_settings) values ('00000000-0000-0000-0000-000000000001', '{"discreet_notifications":"true"}')
  on conflict (user_id) do update set privacy_settings = excluded.privacy_settings;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare v_claim uuid;begin
  v_claim := public.request_listing_ownership('organizations','10000000-0000-0000-0000-000000000001',
    'https://example.org/team','Discreet email check, rolled back.');
  perform set_config('test.discreet_claim', v_claim::text, true);
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.review_listing_ownership(current_setting('test.discreet_claim')::uuid,'rejected','Confidential reason text.');
reset role;
do $$begin
  if (select count(*) from public.test_email_log) <> 2 then raise exception 'discreet: expected 2 emails'; end if;
  if exists(select 1 from public.test_email_log where payload->>'subject' <> 'You have a new notification') then
    raise exception 'discreet subject leaks'; end if;
  if exists(select 1 from public.test_email_log
      where payload->>'html' ilike '%Test org%' or payload->>'text' ilike '%Test org%'
         or payload->>'html' ilike '%Confidential%' or payload->>'text' ilike '%Confidential%') then
    raise exception 'discreet email leaks the listing name or review notes'; end if;
end$$;
rollback;

-- The pending cap applies to the domain pending branch.
begin;
update auth.users set email='owner@test-venue.example' where id='00000000-0000-0000-0000-000000000001';
update public.venues set website='https://test-venue.example/queer' where slug='test-venue';
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes)
  select 'venues', gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'owner@test-venue.example', 'Seed '||g,
         'https://example.org/team', 'Seeded pending claim number '||g from generate_series(1,20) g;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin
    perform public.claim_listing_by_email_domain('venues','10000000-0000-0000-0000-000000000001');
    raise exception 'pending cap not enforced on the domain branch';
  exception when others then
    if sqlerrm not like '%Finish your pending claims%' then raise; end if;
  end;
end$$;
rollback;
