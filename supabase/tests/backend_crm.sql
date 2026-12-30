begin;
insert into public.organizations(id,name,slug,claim_status) values
  ('10000000-0000-0000-0000-000000000001','Test Pride','test-pride','verified');
insert into public.contact_submissions(id,name,email,category,message) values
  ('20000000-0000-0000-0000-000000000001','Test organiser','source@example.invalid','general','Original ticket');
select set_config('test.crm_ticket', (select id::text from public.contact_center_tickets
  where source_type = 'contact' and source_id = '20000000-0000-0000-0000-000000000001'), true);
insert into public.email_subscribers(email,status) values ('organizer@example.invalid','confirmed');
insert into public.email_suppressions(email) values ('organizer@example.invalid');
insert into public.affiliate_partners(organization_id,partner_name,enabled)
values ('10000000-0000-0000-0000-000000000001','Pride affiliate',true);
insert into public.email_outbox(id,recipient_email,template_key,status,payload,erased_at) values
 (gen_random_uuid(),'Organizer@Example.invalid','welcome','delivered','{"subject":"Welcome","text":"Hello https://example.invalid/secret"}',null),
 (gen_random_uuid(),'organizer@example.invalid','login_code','accepted','{"subject":"secret","text":"secret"}',null),
 (gen_random_uuid(),'other@example.invalid','welcome','delivered','{"subject":"secret"}',null),
 (gen_random_uuid(),'organizer@example.invalid','welcome','delivered','{"subject":"secret"}',now());
insert into public.notifications(user_id,type,title) select id,'system','Hello' from auth.users;
insert into public.notifications(user_id,type,title) select id,'dm','secret' from auth.users;
insert into public.contact_submissions(name,email,category,message) values
  ('Another sender','organizer@example.invalid','general','Earlier inbound'),
  ('Test organiser','unrelated@example.invalid','general','Never include');
select set_config('test.other_ticket',(select t.id::text from public.contact_center_tickets t join public.contact_submissions c on c.id=t.source_id where c.message='Earlier inbound'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);

do $$
declare
  org uuid := '10000000-0000-0000-0000-000000000001';
  ticket uuid := current_setting('test.crm_ticket')::uuid;
  actor uuid := auth.uid();
  payload jsonb := jsonb_build_object('name','Test Pride partnership','organization_id',org,
    'owner_id',actor,'stage','in_progress','follow_up_on',current_date - 1,'next_step','Review proposal');
  relationship uuid;
  other uuid;
  contact uuid;
  detail jsonb;
begin
  assert public.crm_queue(p_org=>org)#>>'{rows,0,organization_id}'=org::text;
  assert public.crm_queue(p_org=>org)#>>'{rows,0,relationship_id}' is null;
  other := public.crm_save('{"name":"Ticket sender","contact_email":"ticket@example.invalid"}',p_ticket=>ticket);
  assert public.crm_detail(other)#>>'{contacts,0,email}'='ticket@example.invalid';
  perform public.crm_ticket_link(other,ticket,true);
  relationship := public.crm_save(payload,p_ticket => ticket);
  assert public.crm_detail(p_ticket => ticket)->>'id' = relationship::text;
  assert public.crm_detail(relationship)->>'claim_status' = 'verified';
  assert (public.crm_businesses('test pride')->>'total')::int = 1;
  assert public.crm_businesses('test pride')->'rows'->0->>'relationship_id' = relationship::text;
  assert public.crm_organizations('test pride')->0->>'relationship_id' = relationship::text;
  assert (public.crm_list('', 'mine')->>'total')::integer = 1;
  assert (public.crm_list('', 'due')->>'total')::integer = 1;
  assert (public.crm_list('', 'all',p_page => 1)->'rows') = '[]'::jsonb;
  assert (public.crm_list(p_org => org)->>'total')::integer = 1;

  begin
    perform public.crm_save(payload);
    raise exception 'Duplicate organisation allowed';
  exception when raise_exception then
    assert sqlerrm = 'Organisation already has a relationship';
  end;

  perform public.crm_note(relationship,'Review with events team');
  perform public.crm_contact_save(relationship,'{"name":"Test organiser","email":"Organizer@Example.Invalid","role":"Director"}');
  assert (public.crm_list('organizer@example.invalid')->>'total')::integer = 1;
  assert public.crm_queue('Review with events team','due')#>>'{rows,0,relationship_id}'=relationship::text;
  assert public.crm_queue('organizer@example.invalid','businesses')->>'total'='1';
  assert public.crm_queue('test pride')->>'total'='1';
  assert public.crm_queue(p_org=>org)->>'due'='1';
  detail := public.inbox_contact_timeline(p_ticket=>ticket);
  assert detail=public.inbox_contact_timeline(p_id=>relationship);
  assert detail=public.inbox_contact_timeline(p_org=>org);
  assert detail=public.inbox_contact_timeline(p_ticket=>current_setting('test.other_ticket')::uuid);
  assert detail#>>'{reminder,step}'='Review proposal';
  assert detail->'rows' @> '[{"kind":"inbound","body":"Original ticket"},{"kind":"inbound","body":"Earlier inbound"},{"kind":"automatic","status":"delivered"},{"kind":"note","body":"Review with events team"}]';
  assert detail::text not like '%Never include%' and detail::text not like '%secret%';
  assert public.inbox_contact_timeline(p_ticket=>ticket,p_page=>1)->'rows'='[]';
  detail := public.crm_history(relationship,p_filter=>'messages');
  assert detail->>'total'='2' and detail::text not like '%secret%';
  assert detail->'rows' @> '[{"body":"Hello [link]","status":"delivered"}]';
  assert public.crm_history(relationship,p_filter=>'messages',p_page=>1)->'rows'='[]';
  assert public.crm_history(relationship)->'rows' @> '[{"kind":"contact_added","body":"Test organiser · Director"},{"kind":"ticket_event"}]';
  assert public.crm_history(p_member=>actor)->>'total'='1';
  detail := public.crm_detail(relationship);
  assert detail#>>'{contacts,0,subscription_status}' = 'suppressed';
  assert detail#>>'{contacts,0,subscriber_id}' is not null;
  assert detail#>>'{affiliate_partners,0,name}' = 'Pride affiliate';
  assert (public.crm_list()->'counts'->>'due')::integer = 1;
  assert public.crm_detail(relationship,p_activity_page=>1)->'activity' = '[]'::jsonb;
  assert detail#>>'{contacts,0,email}' = 'organizer@example.invalid';
  assert jsonb_array_length(detail->'contacts') = 1;
  assert detail->'activity' @> '[{"kind":"note","body":"Review with events team"}]';
  assert not (detail::text like '%source@example.invalid%');
  contact := (detail#>>'{contacts,0,id}')::uuid;
  perform public.crm_contact_save(relationship,'{"name":"Updated organiser"}',contact,1);
  begin
    perform public.crm_contact_save(relationship,'{"name":"Stale organiser"}',contact,1);
    raise exception 'Stale contact update allowed';
  exception when raise_exception then
    assert sqlerrm = 'Contact changed. Reload before saving.';
  end;
  perform public.crm_contact_save(relationship,'{}',contact,2,true);
  assert public.crm_detail(relationship)->'contacts' = '[]'::jsonb;

  perform public.crm_ticket_link(relationship,ticket);
  assert (select count(*) from jsonb_array_elements(public.crm_detail(relationship)->'activity') a
    where a->>'kind' = 'ticket_linked') = 1;
  other := public.crm_save('{"name":"Independent relationship"}');
  begin
    perform public.crm_ticket_link(other,ticket);
    raise exception 'Conflicting ticket link allowed';
  exception when raise_exception then
    assert sqlerrm = 'Ticket already belongs to another relationship';
  end;
  begin
    perform public.crm_save('{"name":"Duplicate ticket relationship"}',p_ticket => ticket);
    raise exception 'Conflicting ticket created a relationship';
  exception when raise_exception then
    assert sqlerrm = 'Ticket already belongs to another relationship';
  end;
  assert (public.crm_list('Duplicate ticket relationship')->>'total')::int = 0;
  perform public.crm_ticket_link(relationship,ticket,true);
  assert public.crm_detail(p_ticket => ticket) is null;
  perform public.crm_ticket_link(relationship,ticket);

  perform public.crm_save(payload || jsonb_build_object('stage','closed','member_id',actor),relationship,1);
  assert public.crm_queue(p_org=>org,p_member=>actor)->>'total'='1';
  assert public.crm_queue('Test Pride','members')->>'total'='1';
  assert public.crm_queue('Test Pride','due')->>'total'='0';
  assert public.crm_member(actor)->>'relationship_id' = relationship::text;
  assert public.crm_members()->'rows' @> jsonb_build_array(jsonb_build_object(
    'id',actor,'has_profile',false,'relationship_id',relationship));
  assert (public.crm_list('','all',p_member => actor)->>'total')::int = 1;
  assert (public.crm_list('', 'due')->>'total')::integer = 0;
  assert (public.crm_list('', 'all','closed')->>'total')::integer = 1;
  begin
    perform public.crm_save(payload,relationship,1);
    raise exception 'Stale relationship update allowed';
  exception when raise_exception then
    assert sqlerrm = 'Relationship changed. Reload before saving.';
  end;
  begin
    perform 1 from public.crm_contacts;
    raise exception 'Direct table access allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$
begin
  begin
    perform public.inbox_contact_timeline(p_member=>auth.uid());
    raise exception 'Nonadmin timeline allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.crm_history();
    raise exception 'Nonadmin history allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.crm_queue();
    raise exception 'Nonadmin queue allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.crm_list();
    raise exception 'Nonadmin list allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.crm_save('{"name":"Unauthorized"}');
    raise exception 'Nonadmin write allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
set local role anon;
do $$
begin
  begin
    perform public.crm_detail();
    raise exception 'Anonymous read allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

delete from public.contact_submissions where id = '20000000-0000-0000-0000-000000000001';
do $$
begin
  assert not exists(select 1 from public.crm_ticket_links where ticket_id = current_setting('test.crm_ticket')::uuid);
end;
$$;
rollback;
