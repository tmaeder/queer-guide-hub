-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991797000001 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
create table public.staff_message_replies (
  id uuid primary key,
  source_type text not null check (source_type in ('email','contact','report')),
  source_id uuid not null,
  sender_id uuid not null references auth.users(id),
  recipient text not null,
  from_address text not null,
  subject text not null,
  body text not null check (length(btrim(body)) between 1 and 5000),
  outbox_id uuid not null unique references public.email_outbox(id),
  created_at timestamptz not null default now()
);
create index staff_message_replies_source_idx on public.staff_message_replies(source_type,source_id,created_at);
create index staff_message_replies_sender_idx on public.staff_message_replies(sender_id,created_at desc);
alter table public.staff_message_replies enable row level security;
revoke all on public.staff_message_replies from public,anon,authenticated;
grant select on public.staff_message_replies to authenticated;
grant all on public.staff_message_replies to service_role;
create policy staff_message_replies_admin_read on public.staff_message_replies for select to authenticated
using (exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin'));

create function public.staff_reply_status(p_actor uuid,p_request uuid) returns jsonb
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then
  raise exception 'admin_required' using errcode='42501';
 end if;
 select jsonb_build_object('reply_id',r.id,'outbox_id',o.id,'recipient',r.recipient,
   'from_address',r.from_address,'status',o.status,'provider_id',o.provider_id,'last_error',o.last_error)
 into result from public.staff_message_replies r join public.email_outbox o on o.id=r.outbox_id
 where r.id=p_request and r.sender_id=p_actor;
 return result;
end $$;
revoke all on function public.staff_reply_status(uuid,uuid) from public,anon,authenticated;
grant execute on function public.staff_reply_status(uuid,uuid) to service_role;

create function public.staff_reply_prepare(p_actor uuid,p_request uuid,p_source_type text,p_source_id uuid,p_body text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 existing public.staff_message_replies;
 target text; sender_address text := 'support@queer.guide'; title text;
 metadata jsonb; source_record record; account_id uuid; message_id text;
 headers jsonb := '{}'::jsonb; payload jsonb; queued public.email_outbox;
begin
 if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then
  raise exception 'admin_required' using errcode='42501';
 end if;
 if p_request is null or p_source_id is null or p_source_type not in ('email','contact','report')
  or p_body is null or length(btrim(p_body)) not between 1 and 5000 then
  raise exception 'invalid_reply' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,731));
 select * into existing from public.staff_message_replies where id=p_request;
 if found then
  if existing.sender_id<>p_actor or existing.source_type<>p_source_type or existing.source_id<>p_source_id
   or existing.body<>btrim(p_body) then raise exception 'reply_request_conflict' using errcode='22023'; end if;
  return public.staff_reply_status(p_actor,p_request);
 end if;
 if p_source_type='email' then
  select from_address,to_address,subject,ai_extraction into source_record from public.email_ingestions
   where id=p_source_id and ai_extraction->>'source'='public_admin_email';
  if not found then raise exception 'message_not_found' using errcode='P0002'; end if;
  metadata:=source_record.ai_extraction;
  target:=coalesce(nullif(btrim(metadata->>'reply_to'),''),source_record.from_address);
  if source_record.to_address ~ '^[a-z][a-z0-9-]*@queer[.]guide$' then sender_address:=source_record.to_address; end if;
  title:=source_record.subject;
  message_id:=metadata->>'message_id';
  if message_id ~ '^<[^<>[:space:]]+>$' and length(message_id)<=998 then
   headers:=jsonb_build_object('In-Reply-To',message_id,'References',message_id);
  end if;
 elsif p_source_type='contact' then
  select email,category into source_record from public.contact_submissions where id=p_source_id;
  if not found then raise exception 'message_not_found' using errcode='P0002'; end if;
  target:=source_record.email; title:='Contact: '||source_record.category;
 else
  select data,submitted_by into source_record from public.community_submissions
   where id=p_source_id and content_type in ('feedback','correction');
  if not found then raise exception 'message_not_found' using errcode='P0002'; end if;
  target:=nullif(btrim(source_record.data->>'contact_email'),''); title:=source_record.data->>'title';
  if target is null and source_record.submitted_by is not null then
   select email,id into target,account_id from auth.users
    where id=source_record.submitted_by and email_confirmed_at is not null;
  end if;
 end if;
 target:=lower(btrim(target));
 if target is null or length(target)>254 or target !~ '^[^[:space:]<>@,;]+@[^[:space:]<>@,;]+[.][^[:space:]<>@,;]+$' then
  raise exception 'no_reply_address' using errcode='22023';
 end if;
 title:=left(regexp_replace(coalesce(nullif(btrim(title),''),'your message'),'[[:cntrl:]]',' ','g'),990);
 if title !~* '^re:' then title:='Re: '||title; end if;
 headers:=headers||jsonb_build_object('X-Queer-Guide-Staff-Reply',p_request::text);
 payload:=jsonb_build_object('category','transactional','from','Queer Guide <'||sender_address||'>',
   'to',target,'subject',title,'text',btrim(p_body),
   'html','<pre style="white-space:pre-wrap;font-family:system-ui">'||
     replace(replace(replace(btrim(p_body),'&','&amp;'),'<','&lt;'),'>','&gt;')||'</pre>',
   'headers',headers);
 queued:=public.email_enqueue('staff-reply:'||p_request::text,target,payload,null,null,account_id);
 insert into public.staff_message_replies(id,source_type,source_id,sender_id,recipient,from_address,subject,body,outbox_id)
 values(p_request,p_source_type,p_source_id,p_actor,target,sender_address,title,btrim(p_body),queued.id);
 return public.staff_reply_status(p_actor,p_request);
end $$;
revoke all on function public.staff_reply_prepare(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.staff_reply_prepare(uuid,uuid,text,uuid,text) to service_role;

create function public.staff_reply_list() returns table(
 id uuid,source_type text,source_id uuid,sender_id uuid,recipient text,from_address text,
 subject text,body text,created_at timestamptz,delivery_status text,last_error text
) language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then
  raise exception 'admin_required' using errcode='42501';
 end if;
 return query select r.id,r.source_type,r.source_id,r.sender_id,r.recipient,r.from_address,r.subject,r.body,r.created_at,o.status,o.last_error
 from public.staff_message_replies r join public.email_outbox o on o.id=r.outbox_id order by r.created_at desc limit 500;
end $$;
revoke all on function public.staff_reply_list() from public,anon;
grant execute on function public.staff_reply_list() to authenticated;
;
