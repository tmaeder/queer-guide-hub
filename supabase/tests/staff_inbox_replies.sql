begin;
do $$
declare actor uuid; contact_id uuid:=gen_random_uuid(); email_id uuid:=gen_random_uuid(); report_id uuid:=gen_random_uuid();
 request_id uuid:=gen_random_uuid(); other_request uuid:=gen_random_uuid(); a jsonb; b jsonb; stored jsonb;
begin
 select r.user_id into actor from public.user_roles r join auth.users u on u.id=r.user_id
 where r.role='admin' and u.email_confirmed_at is not null limit 1;
 if actor is null then raise exception 'test requires an existing verified admin'; end if;
 insert into public.contact_submissions(id,name,email,category,message) values(contact_id,'Reply SQL test','reply-test@example.org','support','SQL rollback test');
 a:=public.staff_reply_prepare(actor,request_id,'contact',contact_id,'Plain <reply> & safe');
 b:=public.staff_reply_prepare(actor,request_id,'contact',contact_id,'Plain <reply> & safe');
 if a->>'outbox_id' is distinct from b->>'outbox_id' then raise exception 'retry created duplicate'; end if;
 select payload into stored from public.email_outbox where id=(a->>'outbox_id')::uuid;
 if stored->>'to'<>'reply-test@example.org' or stored->>'from'<>'Queer Guide <support@queer.guide>'
  or stored->>'html' not like '%&lt;reply&gt; &amp; safe%' then raise exception 'invalid delivery snapshot'; end if;
 begin
  perform public.staff_reply_prepare(actor,request_id,'contact',contact_id,'Changed body');
  raise exception 'conflicting request accepted';
 exception when sqlstate '22023' then if sqlerrm<>'reply_request_conflict' then raise; end if; end;
 begin
  perform public.staff_reply_prepare(gen_random_uuid(),gen_random_uuid(),'contact',contact_id,'Reply');
  raise exception 'nonadmin accepted';
 exception when insufficient_privilege then null; end;
 insert into public.email_ingestions(id,from_address,to_address,subject,status,ai_extraction)
 values(email_id,'bounce@example.org','dmca@queer.guide',E'Subject\r\nInjected: header','no_content',
 '{"source":"public_admin_email","reply_to":"human@example.org","message_id":"<original@example.org>"}');
 a:=public.staff_reply_prepare(actor,other_request,'email',email_id,'Email reply');
 select payload into stored from public.email_outbox where id=(a->>'outbox_id')::uuid;
 if stored->>'to'<>'human@example.org' or stored->>'from'<>'Queer Guide <dmca@queer.guide>'
  or stored->'headers'->>'In-Reply-To'<>'<original@example.org>' or stored->>'subject' ~ E'[\r\n]' then
  raise exception 'original reply identity or headers lost'; end if;
 insert into public.community_submissions(id,content_type,data) values(report_id,'feedback','{"title":"Anonymous","description":"No address"}');
 begin
  perform public.staff_reply_prepare(actor,gen_random_uuid(),'report',report_id,'Reply');
  raise exception 'anonymous reply accepted';
 exception when sqlstate '22023' then if sqlerrm<>'no_reply_address' then raise; end if; end;
 update public.community_submissions set submitted_by=actor where id=report_id;
 a:=public.staff_reply_prepare(actor,gen_random_uuid(),'report',report_id,'Reply to member');
 if a->>'recipient' is null then raise exception 'member account address not resolved'; end if;
 update public.community_submissions set content_type='correction',data='{"title":"Correction","contact_email":"correction@example.org"}' where id=report_id;
 a:=public.staff_reply_prepare(actor,gen_random_uuid(),'report',report_id,'Correction reply');
 if a->>'recipient'<>'correction@example.org' then raise exception 'correction address lost'; end if;
 if has_function_privilege('anon','public.staff_reply_prepare(uuid,uuid,text,uuid,text)','execute')
  or has_function_privilege('authenticated','public.staff_reply_prepare(uuid,uuid,text,uuid,text)','execute')
  or has_function_privilege('anon','public.staff_reply_list()','execute') then raise exception 'public mutation permission'; end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 if not exists(select 1 from public.staff_reply_list() where id=request_id) then raise exception 'sent history missing'; end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin
  perform public.staff_reply_list(); raise exception 'nonadmin read accepted';
 exception when insufficient_privilege then null; end;
 update public.community_submissions set data='{"title":"Service-role member reply"}',content_type='feedback' where id=report_id;
 perform set_config('app.reply_test_actor',actor::text,true);
 perform set_config('app.reply_test_report',report_id::text,true);
end $$;
set local role service_role;
select public.staff_reply_prepare(current_setting('app.reply_test_actor')::uuid,gen_random_uuid(),
 'report',current_setting('app.reply_test_report')::uuid,'Service role must resolve verified member address');
rollback;
select 'staff reply SQL checks passed; all fixtures rolled back' as verification;
