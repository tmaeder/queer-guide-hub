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
