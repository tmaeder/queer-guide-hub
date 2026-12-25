-- Checks for the listing_claim_outreach migration. Run by supabase/tests/isolated/run_listing_owner_management.py.
-- Admin is ...0003 (stub is_admin); ...0001 and ...0002 are ordinary confirmed accounts.

-- Settings and batches are closed to clients; one settings row with the default cap.
do $$begin
  if (select count(*) from public.listing_claim_outreach_settings) <> 1
     or (select daily_cap from public.listing_claim_outreach_settings) <> 50 then
    raise exception 'outreach settings row missing or wrong'; end if;
  if has_table_privilege('authenticated','public.listing_claim_outreach_settings','select')
     or has_table_privilege('anon','public.listing_claim_outreach_settings','select')
     or has_table_privilege('authenticated','public.listing_claim_invitation_batches','select')
     or has_table_privilege('authenticated','public.listing_claim_outreach_settings','update') then
    raise exception 'outreach tables open to clients'; end if;
end$$;

-- State: admin only; empty state is unpaused with the full cap.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin perform public.listing_claim_outreach_state(); raise exception 'non-admin read outreach state';
  exception when insufficient_privilege then null; end;
  begin perform public.listing_claim_outreach_resume(); raise exception 'non-admin resumed outreach';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare s jsonb;begin
  s := public.listing_claim_outreach_state();
  if (s->>'sent_24h')::int <> 0 or (s->>'cap')::int <> 50 or (s->>'remaining')::int <> 50
     or (s->>'paused')::boolean or s->>'pause_reason' is not null then
    raise exception 'empty outreach state wrong: %', s; end if;
end$$;
rollback;

-- State: a complaint pauses; resume clears it.
begin;
with i as (
  insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,expires_at)
  values('venues',gen_random_uuid(),'x@complaint.example','outreach','hc',now()+interval '30 days') returning id)
insert into public.email_outbox(idempotency_key,recipient_email,status)
  select 'listing-claim-outreach:'||id,'x@complaint.example','complained' from i;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare s jsonb;begin
  s := public.listing_claim_outreach_state();
  if not (s->>'paused')::boolean or (s->>'complaints')::int <> 1 or s->>'pause_reason' is null
     or (s->>'sent_24h')::int <> 1 or (s->>'remaining')::int <> 49 then
    raise exception 'complaint did not pause: %', s; end if;
  s := public.listing_claim_outreach_resume();
  if (s->>'paused')::boolean then raise exception 'resume did not clear the pause: %', s; end if;
end$$;
reset role;
do $$begin
  if (select updated_by from public.listing_claim_outreach_settings) is distinct from '00000000-0000-0000-0000-000000000003' then
    raise exception 'resume not attributed'; end if;
end$$;
rollback;

-- State: 5% bounces over at least 20 sends pause; fewer than 20 sends never do.
begin;
with i as (
  insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,expires_at)
  select 'venues',gen_random_uuid(),'b'||g||'@bounce.example','outreach','hb'||g,now()+interval '30 days'
  from generate_series(1,19) g returning id, email)
insert into public.email_outbox(idempotency_key,recipient_email,status)
  select 'listing-claim-outreach:'||id,email,case when email='b1@bounce.example' then 'bounced' else 'delivered' end from i;
do $$declare s jsonb;begin
  s := public.listing_claim_outreach_state();
  if (s->>'paused')::boolean then raise exception '1 bounce in 19 sends paused: %', s; end if;
end$$;
with i as (
  insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,expires_at)
  values('venues',gen_random_uuid(),'b20@bounce.example','outreach','hb20',now()+interval '30 days') returning id, email)
insert into public.email_outbox(idempotency_key,recipient_email,status) select 'listing-claim-outreach:'||id,email,'delivered' from i;
do $$declare s jsonb;begin
  s := public.listing_claim_outreach_state();
  if not (s->>'paused')::boolean or (s->>'bounces')::int <> 1 or (s->>'window')::int <> 20 then
    raise exception '1 bounce in 20 sends did not pause: %', s; end if;
end$$;
rollback;

-- Candidates: fixtures for every exclusion. Kept in a temp template so later blocks can reuse it.
create function pg_temp.outreach_fixtures() returns void language sql as $$
  insert into public.countries values('50000000-0000-0000-0000-000000000001','DE','Germany');
  insert into public.cities values('50000000-0000-0000-0000-000000000002','Berlin');
  insert into public.venues(id,name,slug,email,website,created_at,city_id,country_id) values
    ('40000000-0000-0000-0000-000000000001','Auto venue','auto-venue','Info@Auto.example','https://auto.example/',now()-interval '30 days','50000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000001'),
    ('40000000-0000-0000-0000-000000000003','Owned venue','owned-venue','owned@x.example',null,now()-interval '30 days',null,null),
    ('40000000-0000-0000-0000-000000000004','Invited venue','invited-venue','invited@x.example',null,now()-interval '30 days',null,null),
    ('40000000-0000-0000-0000-000000000005','Declined venue','declined-venue','declined@x.example',null,now()-interval '30 days',null,null),
    ('40000000-0000-0000-0000-000000000006','Suppressed venue','suppressed-venue','suppressed@x.example',null,now()-interval '30 days',null,null),
    ('40000000-0000-0000-0000-000000000009','Young venue','young-venue','info@young.example','https://young.example/',now(),null,null),
    ('40000000-0000-0000-0000-000000000019','Erased venue','erased-venue','erased@x.example',null,now()-interval '30 days',null,null),
    ('40000000-0000-0000-0000-000000000010','Dup older','dup-older','dup@x.example',null,now()-interval '20 days',null,null),
    ('40000000-0000-0000-0000-000000000011','Dup newer','dup-newer','DUP@x.example',null,now()-interval '10 days',null,null),
    ('40000000-0000-0000-0000-000000000015','Recent venue','recent-venue','recent@x.example',null,now()-interval '30 days',null,null),
    ('40000000-0000-0000-0000-000000000018','Invalid venue','invalid-venue','not an email',null,now()-interval '30 days',null,null);
  insert into public.venues(id,name,slug,email,created_at,safety_gated) values
    ('40000000-0000-0000-0000-000000000002','Gated venue','gated-venue','gated@x.example',now()-interval '30 days',true);
  insert into public.venues(id,name,slug,email,created_at,closed_at) values
    ('40000000-0000-0000-0000-000000000012','Closed venue','closed-venue','closed@x.example',now()-interval '30 days',now());
  insert into public.venues(id,name,slug,email,created_at,review_status) values
    ('40000000-0000-0000-0000-000000000013','Archived venue','archived-venue','archived@x.example',now()-interval '30 days','archived');
  insert into public.venues(id,name,slug,email,created_at,duplicate_of_id) values
    ('40000000-0000-0000-0000-000000000014','Duplicate venue','duplicate-venue','duplicate@x.example',now()-interval '30 days','40000000-0000-0000-0000-000000000001');
  insert into public.organizations(id,name,slug,email,created_at,roles,primary_venue_id) values
    ('40000000-0000-0000-0000-000000000007','Shadow org','shadow-org','shadow@x.example',now()-interval '30 days','{venue}','40000000-0000-0000-0000-000000000001'),
    ('40000000-0000-0000-0000-000000000008','Normal org','normal-org','org@org.example',now()-interval '30 days','{venue,organizer}','40000000-0000-0000-0000-000000000001');
  insert into public.organizations(id,name,slug,email,created_at,status) values
    ('40000000-0000-0000-0000-000000000017','Inactive org','inactive-org','inactive@x.example',now()-interval '30 days','inactive');
  insert into public.hotels(id,name,slug,email,created_at) values
    ('40000000-0000-0000-0000-000000000016','Hotel h16','hotel-h16','hotel@hotel.example',now()-interval '30 days');
  insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
    values('venues','40000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','x@example.org','Owned venue','https://example.org','twenty characters of evidence here','verified');
  insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,expires_at,sent_at,status,responded_at) values
    ('venues','40000000-0000-0000-0000-000000000004','other@x.example','outreach','hi',now()+interval '30 days',now()-interval '200 days','sent',null),
    ('hotels',gen_random_uuid(),'declined@x.example','self_service','hd',now(),now()-interval '800 days','declined',now()-interval '700 days'),
    ('hotels',gen_random_uuid(),'recent@x.example','outreach','hr',now()-interval '370 days',now()-interval '400 days','sent',null);
  insert into public.email_suppressions values('suppressed@x.example');
  insert into public.email_erased_mailboxes values(encode(sha256(convert_to('erased@x.example','UTF8')),'hex'));
  insert into public.hotels(id,name,slug,email,created_at,hotel_type) values
    ('40000000-0000-0000-0000-000000000020','Bnb host','bnb-host','bnb@x.example',now()-interval '30 days','bnb'),
    ('40000000-0000-0000-0000-000000000021','Apartment host','apartment-host','apt@x.example',now()-interval '30 days','apartment'),
    ('40000000-0000-0000-0000-000000000022','Guesthouse','guesthouse','guest@x.example',now()-interval '30 days','guesthouse');
  insert into public.hotels(id,name,slug,email,created_at,closure_status) values
    ('40000000-0000-0000-0000-000000000023','Closed hotel','closed-hotel','closedhotel@x.example',now()-interval '30 days','permanently_closed');
  -- the automatic sender only sends the high tier
  update public.venues set quality_score=90, seo_indexable=true where id='40000000-0000-0000-0000-000000000001';
$$;

-- Candidates read the 6-hourly cache: empty until a refresh, filled after one.
begin;
select pg_temp.outreach_fixtures();
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare s jsonb;begin
  if exists(select 1 from public.listing_claim_outreach_candidates(p_limit => 200)) then
    raise exception 'candidates listed before any refresh'; end if;
  s := public.listing_claim_outreach_state();
  if s->>'pool_refreshed_at' is not null or (s->>'pool_rows')::int <> 0 then raise exception 'state before refresh wrong: %', s; end if;
  begin perform public.refresh_listing_claim_outreach_pool(); raise exception 'admin refreshed the pool';
  exception when insufficient_privilege then null; end;
end$$;
-- Even with execute (PostgREST's service-free roles never get it), a signed-in caller is refused.
reset role;
grant execute on function public.refresh_listing_claim_outreach_pool() to authenticated;
set local role authenticated;
do $$begin
  begin perform public.refresh_listing_claim_outreach_pool(); raise exception 'admin refreshed the pool';
  exception when insufficient_privilege then if sqlerrm not like 'Service role required%' then raise; end if; end;
end$$;
reset role;
revoke execute on function public.refresh_listing_claim_outreach_pool() from authenticated;
select set_config('request.jwt.claim.sub','',true);
do $$declare r jsonb;begin
  r := public.refresh_listing_claim_outreach_pool();
  if (r->>'rows')::int <> 9 or r->>'ms' is null then raise exception 'refresh result wrong: %', r; end if;
  if (select trust from public.listing_claim_outreach_pool_cache where entity_id='40000000-0000-0000-0000-000000000001') <> 'auto'
     or (select email_masked from public.listing_claim_outreach_pool_cache where entity_id='40000000-0000-0000-0000-000000000001') <> 'i***@auto.example' then
    raise exception 'cache row wrong'; end if;
  if has_table_privilege('authenticated','public.listing_claim_outreach_pool_cache','select')
     or has_function_privilege('authenticated','public.refresh_listing_claim_outreach_pool()','execute') then
    raise exception 'pool cache open to clients'; end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
set local role authenticated;
do $$declare s jsonb;begin
  s := public.listing_claim_outreach_state();
  if s->>'pool_refreshed_at' is null or (s->>'pool_rows')::int <> 9 then raise exception 'state after refresh wrong: %', s; end if;
  if (select count(*) from public.listing_claim_outreach_candidates(p_limit => 200)) <> 8 then raise exception 'candidates not read from the cache'; end if;
end$$;
reset role;
-- Changes since the refresh: an outreach invitation for the listing, outreach to the address, a decline, an owner.
insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,expires_at) values
  -- sent to an earlier address of the listing, so only the per-listing rule removes it
  ('venues','40000000-0000-0000-0000-000000000001','old@auto.example','outreach','late1',now()+interval '30 days'),
  ('hotels',gen_random_uuid(),'org@org.example','outreach','late2',now()+interval '30 days');
insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,expires_at,status,responded_at) values
  ('hotels',gen_random_uuid(),'hotel@hotel.example','self_service','late3',now()+interval '1 day','declined',now());
insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,evidence_url,evidence_notes,status)
  values('hotels','40000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000002','x@example.org','Guesthouse','https://example.org','twenty characters of evidence here','verified');
insert into public.email_suppressions values('dup@x.example');
set local role authenticated;
do $$declare v_names text[];begin
  select array_agg(name order by name) into v_names from public.listing_claim_outreach_candidates(p_limit => 200);
  if v_names <> array['Test hotel','Test venue','Young venue'] then raise exception 'stale cache rows listed: %', v_names; end if;
end$$;
rollback;

-- Quality tier: venues by score + indexable + live website; organizations by completeness + matching email.
begin;
select pg_temp.outreach_fixtures();
update public.venues set quality_score=85, seo_indexable=true where slug='young-venue';
update public.venues set quality_score=95, seo_indexable=false where slug='dup-older';
update public.venues set quality_score=95, seo_indexable=true, url_status='broken' where slug='test-venue';
update public.organizations set completeness_score=95 where slug='normal-org';
select public.refresh_listing_claim_outreach_pool();
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare v_names text[]; s jsonb;begin
  select array_agg(name) into v_names from public.listing_claim_outreach_candidates(p_tier => 'high', p_limit => 200);
  if v_names is distinct from array['Auto venue','Young venue'] then raise exception 'high tier wrong: %', v_names; end if;
  select array_agg(name) into v_names from public.listing_claim_outreach_candidates(p_limit => 2);
  if v_names is distinct from array['Auto venue','Young venue'] then raise exception 'high tier not listed first: %', v_names; end if;
  if (select quality from public.listing_claim_outreach_candidates(p_limit => 200) where name='Auto venue') <> 90 then
    raise exception 'quality not returned'; end if;
  if (select tier from public.listing_claim_outreach_candidates(p_limit => 200) where name='Normal org') <> 'normal' then
    raise exception 'org without matching email ranked high'; end if;
  s := public.listing_claim_outreach_state();
  if (s->>'high_rows')::int <> 2 then raise exception 'high_rows wrong: %', s; end if;
  begin perform public.listing_claim_outreach_candidates(p_tier => 'best'); raise exception 'bad tier accepted';
  exception when invalid_parameter_value then null; end;
end$$;
rollback;

-- Sending removes the sent listings from the cache.
begin;
select pg_temp.outreach_fixtures();
select public.refresh_listing_claim_outreach_pool();
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.send_listing_claim_invitations('[{"type":"venues","id":"40000000-0000-0000-0000-000000000001"}]');
reset role;
do $$begin
  if exists(select 1 from public.listing_claim_outreach_pool_cache where entity_id='40000000-0000-0000-0000-000000000001') then
    raise exception 'sent listing left in the cache'; end if;
end$$;
rollback;

begin;
select pg_temp.outreach_fixtures();
select public.refresh_listing_claim_outreach_pool();
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin perform public.listing_claim_outreach_candidates(); raise exception 'non-admin listed outreach candidates';
  exception when insufficient_privilege then null; end;
  begin perform public.listing_claim_outreach_preview('venues','40000000-0000-0000-0000-000000000001'); raise exception 'non-admin previewed';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare v_names text[]; r record;begin
  select array_agg(name order by name) into v_names from public.listing_claim_outreach_candidates(p_limit => 200);
  if v_names <> array['Auto venue','Dup older','Guesthouse','Hotel h16','Normal org','Test hotel','Test venue','Young venue'] then
    raise exception 'candidate set wrong: %', v_names; end if;
  select * into r from public.listing_claim_outreach_candidates(p_limit => 200) limit 1;
  if r.name <> 'Auto venue' or r.trust <> 'auto' or r.city <> 'Berlin' or r.country_code <> 'DE'
     or r.email_masked <> 'i***@auto.example' or r.slug <> 'auto-venue' or r.entity_type <> 'venues' then
    raise exception 'first candidate wrong: %', r; end if;
  if (select trust from public.listing_claim_outreach_candidates(p_limit => 200) where name='Test venue') <> 'review' then
    raise exception 'non-root website not marked review'; end if;
  select array_agg(name order by name) into v_names from public.listing_claim_outreach_candidates(p_min_age => interval '7 days', p_limit => 200);
  if 'Young venue' = any(v_names) or 'Test venue' = any(v_names) or not 'Auto venue' = any(v_names) then
    raise exception 'min age not applied: %', v_names; end if;
  select array_agg(name order by name) into v_names from public.listing_claim_outreach_candidates(p_type => 'hotels', p_limit => 200);
  if v_names <> array['Guesthouse','Hotel h16','Test hotel'] then raise exception 'type filter wrong: %', v_names; end if;
  select array_agg(name) into v_names from public.listing_claim_outreach_candidates(p_trust => 'auto', p_limit => 200);
  if v_names <> array['Auto venue','Young venue'] then raise exception 'trust filter wrong: %', v_names; end if;
  select array_agg(name) into v_names from public.listing_claim_outreach_candidates(p_country_code => 'de', p_limit => 200);
  if v_names <> array['Auto venue'] then raise exception 'country filter wrong: %', v_names; end if;
  select array_agg(name) into v_names from public.listing_claim_outreach_candidates(p_limit => 2, p_offset => 1);
  if cardinality(v_names) <> 2 or 'Auto venue' = any(v_names) then raise exception 'paging wrong: %', v_names; end if;
end$$;
rollback;

-- Preview: data notice, escaped, one-line subject, public URL and the claim link.
begin;
update public.venues set name=E'<b>X</b>\n"Y"' where slug='test-venue';
update public.hotels set name=E'A\u202Eevil\u200B\u2066' || repeat('n', 200) where slug='test-hotel';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare p jsonb;begin
  p := public.listing_claim_outreach_preview('hotels','10000000-0000-0000-0000-000000000001');
  if p->>'subject' ~ E'[\u200B-\u200F\u202A-\u202E\u2066-\u2069]' or length(p->>'subject') > 120
     or p->>'subject' not like 'Your listing on queer.guide: Aevil%' then raise exception 'subject not cleaned: %', p->>'subject'; end if;
  p := public.listing_claim_outreach_preview('venues','10000000-0000-0000-0000-000000000001');
  if p->>'subject' like '%'||E'\n'||'%' or p->>'subject' not like 'Your listing on queer.guide: %' then raise exception 'subject wrong: %', p->>'subject'; end if;
  if p->>'html' not like '%&lt;b&gt;X&lt;/b&gt;%' or p->>'html' like '%<b>X</b>%' or p->>'html' like '%"Y"%' then
    raise exception 'html not escaped: %', p->>'html'; end if;
  if p->>'text' not like '%https://queer.guide/claim/%' or p->>'text' not like '%https://queer.guide/venues/test-venue%'
     or p->>'html' not like '%https://queer.guide/venues/test-venue%' then
    raise exception 'links missing: %', p->>'text'; end if;
  if p->>'text' not like '%never asks for your password%' or p->>'text' not like '%This isn''t mine%'
     or p->>'html' not like '%never asks for your password%'
     or p->>'text' not like '%This is the only email we send about this listing unless someone asks to manage it.%'
     or p->>'html' not like '%This is the only email we send about this listing unless someone asks to manage it.%'
     or p->>'text' not like '%flag the listing for correction%' or p->>'html' not like '%flag the listing for correction%'
     or p->>'text' like '%email you again%' or p->>'html' like '%email you again%' then
    raise exception 'notice text missing: %', p->>'text'; end if;
  -- The sender applies the branded shell only when the payload asks for it.
  if p->'wrap'->>'heading' is null or p->'wrap'->'action'->>'url' not like 'https://queer.guide/claim/%' then
    raise exception 'branded wrap missing: %', p->'wrap'; end if;
end$$;
rollback;

-- Send: gates.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
  begin perform public.send_listing_claim_invitations('[{"type":"venues","id":"10000000-0000-0000-0000-000000000001"}]');
    raise exception 'non-admin sent outreach';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
  begin perform public.send_listing_claim_invitations('[{"type":"venues","id":"10000000-0000-0000-0000-000000000001"}]', 'auto');
    raise exception 'admin used the automatic origin';
  exception when insufficient_privilege then null; end;
  begin perform public.send_listing_claim_invitations((select jsonb_agg(jsonb_build_object('type','venues','id',gen_random_uuid())) from generate_series(1,51)));
    raise exception '51 items accepted';
  exception when invalid_parameter_value then null; end;
end$$;
reset role;
select set_config('request.jwt.claim.sub','',true);
do $$begin
  begin perform public.send_listing_claim_invitations('[{"type":"venues","id":"10000000-0000-0000-0000-000000000001"}]', 'admin');
    raise exception 'service session used the admin origin';
  exception when insufficient_privilege then null; end;
end$$;
rollback;
do $$begin
  if has_function_privilege('anon','public.send_listing_claim_invitations(jsonb,text)','execute')
     or has_function_privilege('anon','public.listing_claim_outreach_candidates(text,text,text,integer,integer,interval,text)','execute')
     or has_function_privilege('authenticated','public.listing_claim_outreach_eligible(text,uuid)','execute')
     or has_function_privilege('authenticated','public.listing_claim_outreach_email(text,uuid,text)','execute') then
    raise exception 'outreach function grants leaked'; end if;
end$$;

-- Send: creates hashed invitations and one email each; skips ineligible and repeats.
begin;
select pg_temp.outreach_fixtures();
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare r jsonb; n int; v record; v_token text;begin
  r := public.send_listing_claim_invitations('[
    {"type":"venues","id":"40000000-0000-0000-0000-000000000001"},
    {"type":"venues","id":"10000000-0000-0000-0000-000000000001"},
    {"type":"venues","id":"40000000-0000-0000-0000-000000000002"},
    {"type":"venues","id":"40000000-0000-0000-0000-000000000010"},
    {"type":"venues","id":"40000000-0000-0000-0000-000000000011"},
    {"type":"events","id":"10000000-0000-0000-0000-000000000001"},
    {"type":"venues","id":"not-a-uuid"},
    {"id":"40000000-0000-0000-0000-000000000016"},
    {"type":"venues"}]');
  if (r->>'sent')::int <> 3 or (r->>'skipped')::int <> 6 or (r->>'remaining')::int <> 47 or r->>'batch_id' is null then
    raise exception 'send result wrong: %', r; end if;
  if (select count(*) from public.test_email_log where template='listing_claim_outreach') <> 3
     or (select count(distinct key) from public.test_email_log where key like 'listing-claim-outreach:%') <> 3 then
    raise exception 'outreach emails not queued once each'; end if;
  for v in select l.*, i.token_hash, i.requested_by, i.batch_id, i.expires_at, i.email from public.test_email_log l
      join public.listing_claim_invitations i on l.key = 'listing-claim-outreach:' || i.id where l.template='listing_claim_outreach' loop
    v_token := substring(v.payload->>'text' from '/claim/([0-9a-f]{64})');
    if v_token is null or v.token_hash <> encode(sha256(convert_to(v_token,'UTF8')),'hex') then raise exception 'token not hashed: %', v.payload; end if;
    if v.requested_by <> '00000000-0000-0000-0000-000000000003' or v.batch_id <> (r->>'batch_id')::uuid
       or v.expires_at < now() + interval '29 days' or v.user_id is not null then raise exception 'invitation fields wrong: %', v; end if;
    if v.payload->>'category' <> 'transactional' or v.payload->>'to' <> v.recipient or v.recipient <> v.email then
      raise exception 'payload wrong: %', v.payload; end if;
  end loop;
  if exists(select 1 from public.listing_claim_invitations i join public.test_email_log l
      on l.payload::text like '%' || i.token_hash || '%' where length(i.token_hash) = 64) then raise exception 'hash leaked into the email'; end if;
  r := public.send_listing_claim_invitations('[{"type":"venues","id":"40000000-0000-0000-0000-000000000001"}]');
  if (r->>'sent')::int <> 0 or (r->>'skipped')::int <> 1 then raise exception 'second send to a listing went out: %', r; end if;
end$$;
reset role;
do $$begin
  if (select sent_count from public.listing_claim_invitation_batches order by created_at limit 1) <> 3 then
    raise exception 'batch sent_count wrong'; end if;
end$$;
rollback;

-- Cap trims a batch; a complaint pauses sending until an admin resumes.
begin;
select pg_temp.outreach_fixtures();
update public.listing_claim_outreach_settings set daily_cap = 2;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare r jsonb;begin
  r := public.send_listing_claim_invitations('[
    {"type":"venues","id":"40000000-0000-0000-0000-000000000001"},
    {"type":"organizations","id":"40000000-0000-0000-0000-000000000008"},
    {"type":"hotels","id":"40000000-0000-0000-0000-000000000016"}]');
  if (r->>'sent')::int <> 2 or (r->>'remaining')::int <> 0 then raise exception 'cap not applied: %', r; end if;
end$$;
reset role;
update public.listing_claim_outreach_settings set daily_cap = 50;
update public.email_outbox set status = 'complained' where idempotency_key like 'listing-claim-outreach:%';
set local role authenticated;
do $$declare r jsonb;begin
  begin
    perform public.send_listing_claim_invitations('[{"type":"hotels","id":"40000000-0000-0000-0000-000000000016"}]');
    raise exception 'outreach went out with a complaint on record';
  exception when others then if sqlerrm not like '%paused%' then raise; end if; end;
  perform public.listing_claim_outreach_resume();
  r := public.send_listing_claim_invitations('[{"type":"hotels","id":"40000000-0000-0000-0000-000000000016"}]');
  if (r->>'sent')::int <> 1 then raise exception 'resume did not allow sending: %', r; end if;
end$$;
rollback;

-- Accept: an outreach link works for any confirmed account, not only the admin who sent it.
begin;
select pg_temp.outreach_fixtures();
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.send_listing_claim_invitations('[{"type":"venues","id":"40000000-0000-0000-0000-000000000001"}]');
select set_config('test.token', substring((select payload->>'text' from public.test_email_log where template='listing_claim_outreach') from '/claim/([0-9a-f]{64})'), true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$declare r jsonb;begin
  r := public.get_listing_claim_invitation(current_setting('test.token'));
  if r->>'origin' <> 'outreach' or (r->>'requires_requester')::boolean then raise exception 'outreach read wrong: %', r; end if;
  r := public.accept_listing_claim_invitation(current_setting('test.token'));
  if r->>'status' <> 'verified' then raise exception 'outreach link not accepted by another account: %', r; end if;
end$$;
rollback;

-- Decline: marks the listing's email as disputed (venues, organizations); hotels just decline.
begin;
select pg_temp.outreach_fixtures();
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.send_listing_claim_invitations('[
  {"type":"venues","id":"40000000-0000-0000-0000-000000000001"},
  {"type":"organizations","id":"40000000-0000-0000-0000-000000000008"},
  {"type":"hotels","id":"40000000-0000-0000-0000-000000000016"}]');
reset role;
set local role anon;
do $$declare v_text text;begin
  for v_text in select payload->>'text' from public.test_email_log where template='listing_claim_outreach' loop
    if public.decline_listing_claim_invitation(substring(v_text from '/claim/([0-9a-f]{64})'))->>'status' <> 'declined' then
      raise exception 'outreach decline failed'; end if;
  end loop;
end$$;
reset role;
do $$declare v record;begin
  select needs_attention, enrichment_status into v from public.venues where id='40000000-0000-0000-0000-000000000001';
  if not v.needs_attention or v.enrichment_status->'listing_email_disputed'->>'invitation_id' is null
     or v.enrichment_status->'listing_email_disputed'->>'at' is null then raise exception 'venue not marked disputed: %', v; end if;
  select needs_attention, enrichment_status into v from public.organizations where id='40000000-0000-0000-0000-000000000008';
  if not v.needs_attention or not v.enrichment_status ? 'listing_email_disputed' then raise exception 'org not marked disputed: %', v; end if;
  if not (select enrichment_status ? 'listing_email_disputed' from public.hotels where id='40000000-0000-0000-0000-000000000016') then
    raise exception 'hotel not marked disputed'; end if;
  if (select count(*) from public.listing_claim_invitations where origin='outreach' and status='declined') <> 3 then
    raise exception 'outreach invitations not declined'; end if;
end$$;
rollback;

-- A self-service decline does not mark the listing.
begin;
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.request_listing_claim_code('venues','10000000-0000-0000-0000-000000000001');
reset role;
select public.decline_listing_claim_invitation(substring((select payload->>'text' from public.test_email_log where template='listing_claim_code') from '/claim/([0-9a-f]{64})'));
do $$begin
  if (select needs_attention from public.venues where id='10000000-0000-0000-0000-000000000001') then
    raise exception 'self-service decline marked the listing'; end if;
end$$;
rollback;

-- Batch history: claimed, declined, bounced and pending per batch; admin only.
begin;
select pg_temp.outreach_fixtures();
delete from public.test_email_log;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.send_listing_claim_invitations('[
  {"type":"venues","id":"40000000-0000-0000-0000-000000000001"},
  {"type":"organizations","id":"40000000-0000-0000-0000-000000000008"},
  {"type":"hotels","id":"40000000-0000-0000-0000-000000000016"},
  {"type":"venues","id":"40000000-0000-0000-0000-000000000009"},
  {"type":"venues","id":"40000000-0000-0000-0000-000000000010"}]');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
select public.accept_listing_claim_invitation(substring((select payload->>'text' from public.test_email_log where recipient='info@auto.example') from '/claim/([0-9a-f]{64})'));
select public.decline_listing_claim_invitation(substring((select payload->>'text' from public.test_email_log where recipient='org@org.example') from '/claim/([0-9a-f]{64})'));
do $$begin
  begin perform public.listing_claim_outreach_batches(); raise exception 'non-admin listed batches';
  exception when insufficient_privilege then null; end;
end$$;
reset role;
update public.email_outbox set status='bounced' where recipient_email='hotel@hotel.example';
update public.email_outbox set status='complained' where recipient_email='dup@x.example';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$declare b record;begin
  select * into b from public.listing_claim_outreach_batches();
  if b.origin <> 'admin' or b.sent_count <> 5 or b.claimed <> 1 or b.declined <> 1 or b.bounced <> 1
     or b.complained <> 1 or b.pending <> 1 then
    raise exception 'batch history wrong: %', b; end if;
end$$;
rollback;

-- Automatic runner: registered disabled; sends only to listings older than 7 days; idle while paused.
-- The pool refresh is registered enabled (it sends nothing).
do $$declare a public.admin_automations;begin
  select * into a from public.admin_automations where slug='listing_claim_outreach_pool_refresh';
  if a.slug is null or not a.enabled or a.action->>'type' <> 'cron' or a.schedule <> '7 */6 * * *'
     or a.action->>'command' <> 'select public.refresh_listing_claim_outreach_pool()'
     or a.action->>'jobname' <> 'listing_claim_outreach_pool_refresh' or a.managed_by <> 'system' then
    raise exception 'pool refresh registry row wrong: %', to_jsonb(a); end if;
  select * into a from public.admin_automations where slug='listing_claim_outreach_auto';
  if a.slug is null or a.enabled or a.action->>'type' <> 'cron' or a.schedule <> '15 10 * * *'
     or a.action->>'command' <> 'select public.run_listing_claim_outreach_auto(50)' then
    raise exception 'registry row wrong: %', to_jsonb(a); end if;
  if has_function_privilege('authenticated','public.run_listing_claim_outreach_auto(integer)','execute')
     or has_function_privilege('anon','public.run_listing_claim_outreach_auto(integer)','execute') then
    raise exception 'auto runner callable by clients'; end if;
end$$;

begin;
select pg_temp.outreach_fixtures();
delete from public.test_email_log;
do $$declare r jsonb;begin
  r := public.run_listing_claim_outreach_auto(50);
  if (r->>'sent')::int <> 1 then raise exception 'auto run sent wrong: %', r; end if;
  if (select pool_refreshed_at from public.listing_claim_outreach_settings) is null then
    raise exception 'auto run did not refresh a missing pool'; end if;
  if (select array_agg(recipient order by recipient) from public.test_email_log where template='listing_claim_outreach')
     <> array['info@auto.example'] then
    raise exception 'auto run ignored the minimum age or the trust rule'; end if;
  if exists(select 1 from public.listing_claim_invitation_batches where origin <> 'auto' or created_by is not null)
     or exists(select 1 from public.listing_claim_invitations where origin='outreach' and batch_id is not null and requested_by is not null) then
    raise exception 'auto batch attributed to a person'; end if;
  update public.email_outbox set status='complained' where recipient_email='info@auto.example';
  delete from public.test_email_log;
  r := public.run_listing_claim_outreach_auto(50);
  if not (r->>'paused')::boolean or exists(select 1 from public.test_email_log) then raise exception 'auto run sent while paused: %', r; end if;
end$$;
rollback;

-- The automatic origin is refused to signed-in users.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
do $$begin
  begin perform public.run_listing_claim_outreach_auto(50); raise exception 'admin ran the auto sender';
  exception when insufficient_privilege then null; end;
end$$;
rollback;

-- A client role without a user is never the service: by its claims, or by its database role.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
do $$begin
  begin perform public.listing_claim_outreach_state(); raise exception 'authenticated role without claims treated as service';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  begin perform public.listing_claim_outreach_state(); raise exception 'anon claims treated as service';
  exception when insufficient_privilege then null; end;
end$$;
rollback;

-- A complaint that arrives after a resume pauses again, even for an email sent before the resume.
begin;
select pg_temp.outreach_fixtures();
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
select public.send_listing_claim_invitations('[{"type":"venues","id":"40000000-0000-0000-0000-000000000001"}]');
select public.listing_claim_outreach_resume();
reset role;
update public.email_outbox set status='complained', updated_at=now()+interval '1 second'
  where idempotency_key like 'listing-claim-outreach:%';
do $$declare s jsonb;begin
  s := public.listing_claim_outreach_state();
  if not (s->>'paused')::boolean or (s->>'complaints')::int <> 1 then raise exception 'late complaint ignored: %', s; end if;
end$$;
rollback;

-- service_role claims are the service caller; the PostgREST login role with no claims is not.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$begin
  perform public.listing_claim_outreach_state();
end$$;
reset role;
select set_config('request.jwt.claims','',true);
set local session authorization authenticator;
do $$begin
  begin perform public.listing_claim_outreach_state(); raise exception 'authenticator session treated as service';
  exception when insufficient_privilege then if sqlerrm not like 'Admin required%' then raise; end if; end;
end$$;
rollback;

-- The auto runner refreshes only a pool older than 7 hours.
begin;
select pg_temp.outreach_fixtures();
update public.listing_claim_outreach_settings set pool_refreshed_at = now() - interval '5 hours';
do $$declare r jsonb;begin
  r := public.run_listing_claim_outreach_auto(50);
  if (r->>'sent')::int <> 0 then raise exception 'fresh (empty) pool was refreshed: %', r; end if;
end$$;
update public.listing_claim_outreach_settings set pool_refreshed_at = now() - interval '8 hours';
do $$declare r jsonb;begin
  r := public.run_listing_claim_outreach_auto(50);
  if (r->>'sent')::int <> 1 then raise exception 'stale pool not refreshed: %', r; end if;
end$$;
rollback;
