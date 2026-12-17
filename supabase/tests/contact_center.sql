-- Run against a disposable database or inside this rollback-only transaction.
begin;
select set_config('request.jwt.claim.sub',(select user_id::text from public.user_roles where role='admin' limit 1),true);
do $$
declare source uuid:=gen_random_uuid(); t public.contact_center_tickets; before_count bigint; after_count bigint; payload jsonb;
begin
 if auth.uid() is null then raise exception 'Test needs an admin fixture'; end if;
 insert into public.contact_submissions(id,name,email,category,message)
 values(source,'Contact center test','test@example.invalid','safety','Plain text <script>not HTML</script>');
 select * into strict t from public.contact_center_tickets where source_id=source and source_type='contact';
 assert t.queue='safety' and t.priority='urgent','Safety must route first';
 assert t.response_due_at=t.received_at+interval '1 hour','Safety target must be one hour';
 assert (select count(*) from public.contact_center_events where ticket_id=t.id and kind='intake')=1,'One intake audit event';
 perform public.contact_center_intake('contact_submissions',jsonb_build_object('id',source,'category','general','created_at',now()));
 assert (select count(*) from public.contact_center_tickets where source_id=source)=1,'Replayed intake must not duplicate';
 perform public.contact_center_update(t.id,t.version,jsonb_build_object('assignee_id',auth.uid()));
 begin perform public.contact_center_update(t.id,t.version,'{"status":"resolved"}'); raise exception 'Stale update was accepted';
 exception when serialization_failure then null; end;
 select * into t from public.contact_center_tickets where id=t.id;
 perform public.contact_center_update(t.id,t.version,'{"status":"resolved"}');
 assert exists(select 1 from public.staff_message_archives where source_id=source),'Resolve must archive legacy source';
 select * into t from public.contact_center_tickets where id=t.id;
 perform public.contact_center_update(t.id,t.version,'{"status":"pending"}');
 assert (select status from public.contact_center_tickets where id=t.id)='pending','Reopen must preserve pending state';
 assert not exists(select 1 from public.staff_message_archives where source_id=source),'Reopen must restore source';
 perform public.contact_center_note(t.id,'Private handover');
 assert exists(select 1 from public.contact_center_events where ticket_id=t.id and kind='note' and body='Private handover'),'Private note persisted';
 begin perform public.contact_center_note(t.id,'  '); raise exception 'Empty note accepted'; exception when check_violation then null; end;
 payload:=public.contact_center_list('Contact center test','all','all','contact',0);
 assert (payload->>'total')::integer=1,'Server search and source filter';
 assert payload->'tickets'->0->>'body'='Plain text <script>not HTML</script>','Original body stays literal';
 assert jsonb_array_length(public.contact_center_list('Contact center test','mine','all','contact',0)->'tickets')=1,'Mine filter';
 select * into strict t from public.contact_center_tickets where id=t.id;
 perform public.contact_center_update(t.id,t.version,'{"status":"spam"}');
 assert (select status='spam' and resolved_at is not null and version=t.version+1
  from public.contact_center_tickets where id=t.id),'Marking spam must survive legacy archiving';
 assert exists(select 1 from public.staff_message_archives where source_id=source),'Spam must archive legacy source';
 assert exists(select 1 from public.contact_center_events where ticket_id=t.id and kind='update'
  and body='Status: pending → spam'),'Spam action must be audited';
 payload:=public.contact_center_list('Contact center test','spam','all','contact',0);
 assert (payload->>'total')::integer=1 and payload->'tickets'->0->>'status'='spam','Spam view shows marked ticket';
 assert (payload->'counts'->>'spam')::integer>0,'Spam count includes marked ticket';
 assert (public.contact_center_list('Contact center test','active')->>'total')::integer=0,'Spam is inactive';
 assert (public.contact_center_list('Contact center test','mine')->>'total')::integer=0,'Spam is excluded from assigned work';
 assert (public.contact_center_list('','all','all','all',0,t.id)->'tickets'->0->>'status')='spam','Spam keeps its deep link';
 select * into strict t from public.contact_center_tickets where id=t.id;
 perform public.contact_center_update(t.id,t.version,'{"status":"open"}');
 assert (select status='open' and resolved_at is null from public.contact_center_tickets where id=t.id),'Spam can be reopened';
 assert not exists(select 1 from public.staff_message_archives where source_id=source),'Reopened spam restores source';
 perform public.contact_center_rule_update('technical','low',72,false);
 insert into public.contact_submissions(name,email,category,message) values('Disabled rule','test@example.invalid','bug','Testing fallback');
 assert exists(select 1 from public.contact_center_tickets tt join public.contact_submissions c on c.id=tt.source_id where c.name='Disabled rule' and tt.queue='general'),'Disabled rule falls back';
 begin perform public.contact_center_rule_update('general','normal',48,false); raise exception 'Fallback disabled'; exception when raise_exception then assert sqlerrm='General support is the fallback queue.'; end;
 delete from public.contact_submissions where id=source;
 assert not exists(select 1 from public.contact_center_tickets where id=t.id),'Source erasure removes ticket';
 assert not exists(select 1 from public.contact_center_events where ticket_id=t.id),'Source erasure removes notes';
end $$;
do $$
declare
 spam_source uuid := gen_random_uuid();
 legitimate_source uuid := gen_random_uuid();
 forwarded_source uuid := gen_random_uuid();
 public_mail jsonb := '{"source":"public_admin_email","category":"legal"}';
 phishing_body text := E'Q4 workbook.xlsx\nReview  Online\n2026 Corporate Privacy Act\nCompliance Portal';
 t public.contact_center_tickets;
 ticket_search text;
begin
 insert into public.email_ingestions(id,from_address,to_address,subject,body_text,ai_extraction) values
  (spam_source,'notifications@example.invalid','legal@example.invalid','Shared Documents: Finance review',phishing_body,null),
  (legitimate_source,'finance@example.invalid','legal@example.invalid','Shared Documents: Purchase order','Workbook.xlsx — Review online',public_mail),
  (forwarded_source,'staff@example.invalid','legal@example.invalid','Fwd: Shared Documents: Finance review',phishing_body,public_mail);
 assert not exists(select 1 from public.contact_center_tickets where source_id=spam_source),'Only public support email enters the Contact Center';
 update public.email_ingestions set ai_extraction=public_mail where id=spam_source;
 select * into strict t from public.contact_center_tickets where source_type='email' and source_id=spam_source;
 assert t.status='spam' and t.resolved_at is not null,'Matching email starts in Spam';
 assert exists(select 1 from public.contact_center_events where ticket_id=t.id and kind='intake'
  and actor_id is null and body='Automatically marked as spam: shared spreadsheet phishing template'),'Intake records automatic spam decision';
 ticket_search := '#'||t.number;
 assert (public.contact_center_list(ticket_search,'active')->>'total')::int=0,'Matching email stays out of active queue';
 assert (public.contact_center_list(ticket_search,'spam')->>'total')::int=1,'Matching email is reviewable under Spam';
 assert (select status='open' from public.contact_center_tickets where source_type='email' and source_id=legitimate_source),'Ordinary spreadsheet email remains active';
 assert (select status='open' from public.contact_center_tickets where source_type='email' and source_id=forwarded_source),'Forwarded phishing reports remain active';

 perform public.contact_center_update(t.id,t.version,'{"status":"open"}');
 update public.email_ingestions set ai_extraction=public_mail||'{"reprocessed":true}' where id=spam_source;
 assert (select status='open' and version=t.version+1 from public.contact_center_tickets where id=t.id),'Intake replay preserves staff override';
 assert (select count(*) from public.contact_center_events where ticket_id=t.id and kind='intake')=1,'Intake replay does not duplicate decisions';
end $$;
-- No signed-in actor: every public mutation/list RPC must reject the request.
select set_config('request.jwt.claim.sub','',true);
do $$
begin
 begin perform public.contact_center_list(); raise exception 'Unauthorized listing'; exception when insufficient_privilege then null; end;
 begin perform public.contact_center_update(gen_random_uuid(),1,'{"status":"resolved"}'); raise exception 'Unauthorized update'; exception when insufficient_privilege then null; end;
 begin perform public.contact_center_note(gen_random_uuid(),'test'); raise exception 'Unauthorized note'; exception when insufficient_privilege then null; end;
 begin perform public.contact_center_rule_update('general','normal',48,true); raise exception 'Unauthorized rule update'; exception when insufficient_privilege then null; end;
 begin perform public.contact_center_replies(gen_random_uuid()); raise exception 'Unauthorized replies'; exception when insufficient_privilege then null; end;
 assert not has_function_privilege('anon','public.contact_center_list(text,text,text,text,integer,uuid)','execute'),'Anon has no listing grant';
 assert not has_function_privilege('authenticated','public.contact_center_intake(text,jsonb)','execute'),'Authenticated cannot forge intake';
 assert not has_table_privilege('authenticated','public.contact_center_tickets','update'),'No direct ticket updates';
 assert not has_table_privilege('anon','public.contact_center_events','select'),'No anonymous notes access';
end $$;
set local role authenticated;
do $$ begin
 assert (select count(*) from public.contact_center_tickets)=0,'RLS hides tickets from non-admin';
 assert (select count(*) from public.contact_center_events)=0,'RLS hides activity from non-admin';
end $$;
reset role;
rollback;
