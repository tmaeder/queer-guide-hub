begin;
do $$
declare
 v_admin uuid; v_member uuid; v_source uuid := gen_random_uuid();
begin
 select user_id into strict v_admin from public.user_roles where role='admin' limit 1;
 select id into strict v_member from auth.users where not exists(select 1 from public.user_roles where user_id=id and role='admin') limit 1;
 insert into public.contact_submissions(id,name,email,category,message) values(v_source,'Archive rollback test','archive-test@example.com','other','Rollback-only test');
 perform set_config('request.jwt.claim.sub',v_admin::text,true);
 execute 'set local role authenticated';
 perform public.staff_message_archive('contact',v_source,false);
 perform public.staff_message_archive('contact',v_source,false);
 if (select count(*) from public.staff_message_archives where source_id=v_source)<>1 then raise exception 'archive not idempotent'; end if;
 perform public.staff_message_archive('contact',v_source,true);
 if exists(select 1 from public.staff_message_archives where source_id=v_source) then raise exception 'restore failed'; end if;
 begin
  perform public.staff_message_archive('contact',gen_random_uuid(),false);
  raise exception 'missing source accepted';
 exception when no_data_found then null;
 end;
 perform public.staff_message_archive('contact',v_source,false);
 perform set_config('request.jwt.claim.sub',v_member::text,true);
 if exists(select 1 from public.staff_message_archives) then raise exception 'member can read archive'; end if;
 begin
  perform public.staff_message_archive('contact',v_source,true);
  raise exception 'member can restore archive';
 exception when insufficient_privilege then null;
 end;
 execute 'reset role';
 if has_function_privilege('anon','public.staff_message_archive(text,uuid,boolean)','execute') then raise exception 'anonymous archive access'; end if;
end $$;
rollback;
