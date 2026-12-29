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
