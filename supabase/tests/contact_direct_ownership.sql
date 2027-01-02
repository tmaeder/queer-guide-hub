-- Contact Center fixture for the isolated listing ownership suite.
begin;
alter table auth.users add deleted_at timestamptz, add banned_until timestamptz, add is_anonymous boolean;
alter table public.profiles add username text;
alter table public.email_outbox add delivered_at timestamptz;
create table public.user_roles as select id user_id,'admin'::text as role from auth.users where public.is_admin(id);
create table public.contact_center_tickets(id uuid,number bigint,status text,source_type text,source_id uuid);
create table public.contact_submissions(id uuid,email text);
create table public.community_submissions(id uuid,data jsonb);
create table public.email_ingestions(id uuid,ai_extraction jsonb,from_address text);
create table public.contact_center_events(ticket_id uuid,actor_id uuid,kind text,body text);
create table public.contact_center_content_links(ticket_id uuid,doc_id text,added_by uuid);
create table public.search_documents(doc_id text,entity_type text,entity_id uuid,title text,city text,
  safety_gated boolean,liveness_status text,slug text);

-- private invitation migration
savepoint private_test;
do $$
declare
  ticket uuid:=gen_random_uuid(); venue uuid:='10000000-0000-0000-0000-000000000001';
  admin uuid:='00000000-0000-0000-0000-000000000003';
  member uuid:='00000000-0000-0000-0000-000000000001';
  recipient text:='owner@test-venue.example'; previous uuid; token text; result jsonb;
begin
  update public.venues set email=null,website='https://test-venue.example/' where id=venue;
  update auth.users set email=recipient where id=member;
  insert into public.contact_center_tickets values(ticket,178,'resolved','contact',ticket);
  insert into public.contact_submissions values(ticket,upper(recipient));
  insert into public.search_documents values('venue:private','venue',venue,'Private test','Rome',false,'live','test-venue');
  perform set_config('request.jwt.claim.sub',member::text,true);
  begin
    perform public.contact_center_invite_sender(ticket,'venue:private',recipient);
    raise exception 'Non-admin sent invitation';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert not has_function_privilege('anon','public.contact_center_invite_sender(uuid,text,text,uuid)','execute');
  perform public.contact_center_link(ticket,'venue:private');
  assert (public.contact_center_invitations(ticket)->0->>'can_invite_sender')::boolean;
  insert into public.email_ingestions values(ticket,'{"reply_to":"other@example.org"}',upper(recipient));
  update public.contact_center_tickets set source_type='email' where id=ticket;
  assert public.contact_center_invitations(ticket)->0->>'email'=recipient;
  update public.contact_center_tickets set status='spam' where id=ticket;
  assert public.contact_center_invitations(ticket)='[]'::jsonb;
  update public.contact_center_tickets set status='resolved' where id=ticket;
  begin
    perform public.contact_center_invite_sender(ticket,'venue:private','other@example.org');
    raise exception 'Wrong recipient accepted';
  exception when raise_exception then assert sqlerrm like 'Listing or sender%'; end;
  update public.venues set safety_gated=true where id=venue;
  assert not (public.contact_center_invitations(ticket)->0->>'can_invite_sender')::boolean;
  update public.venues set safety_gated=false where id=venue;
  insert into public.email_suppressions values(recipient);
  assert not (public.contact_center_invitations(ticket)->0->>'can_invite_sender')::boolean;
  delete from public.email_suppressions where email=recipient;
  update public.contact_center_tickets set source_type='contact' where id=ticket;
  perform public.contact_center_invite_sender(ticket,'venue:private',recipient);
  select id into strict previous from public.listing_claim_invitations where private_ticket_id=ticket;
  select substring(payload->>'text' from '/claim/([0-9a-f]{64})') into strict token
    from public.test_email_log where key='listing-claim-outreach:'||previous::text and test_email_log.recipient='owner@test-venue.example';
  assert (public.get_listing_claim_invitation(token)->>'private_invitation')::boolean;
  assert (select email is null from public.venues where id=venue);
  assert not (public.contact_center_invitations(ticket)->0->>'can_invite_sender')::boolean;
  update public.email_outbox set status='delivered' where idempotency_key='listing-claim-outreach:'||previous::text;
  perform public.contact_center_invite_sender(ticket,'venue:private',recipient,previous);
  assert public.get_listing_claim_invitation(token)->>'status'='expired';
  select substring(payload->>'text' from '/claim/([0-9a-f]{64})') into strict token
    from public.test_email_log where key='listing-claim-outreach:'||(public.contact_center_invitations(ticket)->0->>'invitation_id');
  begin
    perform public.accept_listing_claim_invitation(token);
    raise exception 'Another account accepted private link';
  exception when insufficient_privilege then null; end;
  begin
    perform public.decline_listing_claim_invitation(token);
    assert (select not needs_attention from public.venues where id=venue);
    raise exception 'undo decline' using errcode='Z0001';
  exception when sqlstate 'Z0001' then null; end;
  update public.venues set email='public@test-venue.example' where id=venue;
  update auth.users set email=recipient where id=member;
  perform set_config('request.jwt.claim.sub',member::text,true);
  begin
    update public.venues set website='https://other.example/' where id=venue;
    assert public.accept_listing_claim_invitation(token)->>'status'='pending';
    raise exception 'undo pending claim' using errcode='Z0001';
  exception when sqlstate 'Z0001' then null; end;
  result:=public.accept_listing_claim_invitation(token);
  assert result->>'status'='verified', result;
  assert (select email='public@test-venue.example' from public.venues where id=venue);
  begin
    perform public.accept_listing_claim_invitation(token);
    raise exception 'Used link worked again';
  exception when no_data_found then null; end;
end $$;
rollback to private_test;

do $$
declare
  ticket uuid:=gen_random_uuid(); venue uuid:='10000000-0000-0000-0000-000000000001';
  admin uuid:='00000000-0000-0000-0000-000000000003';
  member uuid:='00000000-0000-0000-0000-000000000001';
  email_address text:=member::text||'@example.org'; result uuid;
begin
  insert into public.contact_center_tickets values(ticket,177,'resolved','contact',ticket);
  insert into public.contact_submissions values(ticket,email_address);
  insert into public.search_documents values('venue:test','venue',venue,'Test venue','Rome',false,'live','test-venue');
  perform set_config('request.jwt.claim.sub',member::text,true);
  begin
    perform public.contact_center_assign_listing(ticket,'venue:test',venue,member,email_address);
    raise exception 'Non-admin assigned ownership';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert not has_function_privilege('anon','public.contact_center_assign_listing(uuid,text,uuid,uuid,text)','execute');
  begin
    perform public.contact_center_owner_account('00000000-0000-0000-0000-000000000004@example.org');
    raise exception 'Unverified account accepted';
  exception when raise_exception then assert sqlerrm like 'No active account%'; end;
  begin
    perform public.contact_center_assign_listing(ticket,'venue:test',venue,member,email_address);
    raise exception 'Unlinked listing accepted';
  exception when raise_exception then assert sqlerrm like 'Link this listing%'; end;
  perform public.contact_center_link(ticket,'venue:test');
  result:=public.contact_center_assign_listing(ticket,'venue:test',venue,member,email_address);
  assert (public.contact_center_invitations(ticket)->0->>'managed')::boolean;
  assert exists(select from public.listing_owner_audit where claim_id=result and actor_id=admin);
  assert exists(select from public.contact_center_events where ticket_id=ticket and actor_id=admin);
  assert (select status='resolved' from public.contact_center_tickets where id=ticket);
  begin
    perform public.contact_center_assign_listing(ticket,'venue:test',venue,member,email_address);
    raise exception 'Duplicate assignment accepted';
  exception when raise_exception then assert sqlerrm like 'Existing owner%'; end;
  perform set_config('request.jwt.claim.sub',member::text,true);
  assert public.get_owned_listing(result)->>'name'='Test venue';
end $$;
rollback;
