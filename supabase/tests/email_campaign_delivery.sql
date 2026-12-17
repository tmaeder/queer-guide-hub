begin;
insert into auth.users(id,email) values ('a1688100-0000-4000-8000-000000000001','campaign-admin@example.invalid');
insert into public.user_roles(user_id,role) values ('a1688100-0000-4000-8000-000000000001','admin');
insert into public.email_templates(template_key,name,subject,html_content,text_content)
values ('campaign-fixture','Campaign','Newsletter','<p>Test newsletter</p>','Test newsletter');
set local role service_role;
do $$
declare admin constant uuid:='a1688100-0000-4000-8000-000000000001';
  html constant text:='<html><body><p>Newsletter</p></body></html>';
  content constant text:='Newsletter';
  base constant text:='https://example.invalid/functions/v1/email-subscriptions';
  c uuid; a uuid; result jsonb; audience jsonb; row public.email_outbox; other public.email_outbox; token text;
begin
  insert into public.email_subscribers(email,status,topics,source,consent_version,confirmed_at) values
    ('campaign-first@example.invalid','subscribed',array['newsletter'],'fixture','v1',now()),
    ('campaign-second@example.invalid','subscribed',array['newsletter'],'fixture','v1',now()),
    ('campaign-third@example.invalid','subscribed',array['newsletter'],'fixture','v1',now()),
    ('campaign-pending@example.invalid','pending',array['newsletter'],'fixture','v1',null),
    ('campaign-different-topic@example.invalid','subscribed',array['events'],'fixture','v1',now()),
    ('campaign-no-confirmation@example.invalid','subscribed',array['newsletter'],'fixture','v1',null);
  assert public.email_audience_count('newsletter',null)=3,'Unconfirmed address counted in campaign preview';
  assert (public.email_segment_preview('{"field":"status","op":"eq","value":"subscribed"}','newsletter')->>'eligible')::int=3,
    'Unconfirmed address counted in saved audience preview';
  c:=(public.email_campaign_save('{"name":"Campaign","template_key":"campaign-fixture","topic":"newsletter"}',admin)->>'id')::uuid;
  begin
    perform public.email_campaign_launch(c,1,admin,'Newsletter',html,content,'newsletter@queer.guide',base);
    raise exception 'Unapproved campaign launched';
  exception when serialization_failure then null;
  end;
  perform public.email_campaign_review(c,1,'submit',admin);
  perform public.email_campaign_review(c,1,'approve',admin);
  begin
    perform public.email_campaign_launch(c,1,admin,'Newsletter',html,content,'newsletter@queer.guide',base);
    raise exception 'Campaign launched without audience capture';
  exception when invalid_parameter_value then null;
  end;
  a:=public.email_campaign_snapshot_begin(c,1,admin);
  perform public.email_campaign_snapshot_batch(a);
  audience:=public.email_campaign_audience_report(c)->0;
  assert (audience->>'eligible_at_capture')::int=3,'Unconfirmed address counted in campaign snapshot';
  assert (audience->'excluded'->>'pending_confirmation')::int=1,'Unconfirmed address missing its exclusion reason';
  assert exists(select 1 from jsonb_array_elements(audience->'sample') member
    where member->>'email'='campaign-no-confirmation@example.invalid'
      and member->>'captured_reason'='pending_confirmation' and member->>'current_reason'='pending_confirmation');
  insert into public.email_suppressions(email,reason) values ('campaign-third@example.invalid','hard_bounce');
  result:=public.email_campaign_launch(c,1,admin,'Newsletter',html,content,'newsletter@queer.guide',base);
  assert (result->>'queued_count')::int=2,'Only current confirmed and unsuppressed subscribers may queue';
  assert result=public.email_campaign_launch(c,1,admin,'Newsletter',html,content,'newsletter@queer.guide',base),
    'Repeated launch changed the original receipt';
  assert (select count(*)=2 from public.email_outbox where campaign_id=c),'Repeated launch created more messages';
  assert (select count(*)=1 from public.email_operator_events where object_id=c and action='send');
  begin
    perform public.email_campaign_save('{"name":"Changed","template_key":"campaign-fixture","topic":"newsletter"}',admin,c,1);
    raise exception 'An in-flight campaign was edited';
  exception when serialization_failure then null;
  end;
  select * into row from public.email_outbox where campaign_id=c and recipient_email='campaign-first@example.invalid';
  assert row.payload->'headers'->>'List-Unsubscribe-Post'='List-Unsubscribe=One-Click';
  token:=substring(row.payload->>'text' from 'token=([a-f0-9]{64})');
  assert row.payload->>'text'=content||E'\n\nUnsubscribe: '||base||'?action=unsubscribe&token='||token;
  assert row.payload->>'html' like '%href="'||base||'?action=unsubscribe&amp;token='||token||'">%';
  assert row.payload->>'html' like '%</a></p></body></html>';
  assert exists(select 1 from public.email_subscription_tokens where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex'));
  select * into row from public.email_claim(1,row.id);
  assert row.lease_id is not null;
  assert public.email_subscription_consume(encode(sha256(convert_to(token,'UTF8')),'hex'),'unsubscribe');
  assert not public.email_campaign_dispatch_authorize(row.id,row.lease_id);
  assert (select status='suppressed' from public.email_outbox where id=row.id);
  select * into other from public.email_outbox where campaign_id=c and recipient_email='campaign-second@example.invalid';
  select * into other from public.email_claim(1,other.id);
  assert public.email_campaign_dispatch_authorize(other.id,other.lease_id);
  assert public.email_campaign_provider_event(other.id,'fixture-event','fixture-receipt',other.recipient_email,'delivered',now(),false,false);
  assert not public.email_finish(other.id,other.lease_id,'accepted','resend:fixture-receipt'),
    'An already verified webhook receipt must settle the active lease';
  assert (select provider_id='resend:fixture-receipt' from public.email_outbox where id=other.id);
  assert public.email_campaign_delivery_report(c)->'outcomes' = '{"suppressed":1,"delivered":1}'::jsonb;
  assert not has_function_privilege('authenticated','public.email_campaign_launch(uuid,integer,uuid,text,text,text,text,text)','EXECUTE');
end $$;
rollback;
