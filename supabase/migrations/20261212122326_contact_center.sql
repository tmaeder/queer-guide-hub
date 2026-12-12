-- Unified tickets reference original intake and reuse existing reply/outbox delivery.
create table public.contact_center_rules (
 queue text primary key, label text not null,
 priority text not null check(priority in ('urgent','high','normal','low')),
 response_hours integer not null check(response_hours between 1 and 720),
 enabled boolean not null default true
);
insert into public.contact_center_rules values
 ('safety','Safety & abuse','urgent',1,true),('legal','Legal & privacy','high',4,true),
 ('technical','Technical support','high',24,true),('partnerships','Partnerships','normal',48,true),
 ('general','General support','normal',48,true);
create table public.contact_center_tickets (
 id uuid primary key default gen_random_uuid(), number bigint generated always as identity unique,
 source_type text not null check(source_type in ('email','contact','report')),source_id uuid not null,
 status text not null default 'open' check(status in ('open','pending','resolved')),
 priority text not null check(priority in ('urgent','high','normal','low')),
 queue text not null references public.contact_center_rules(queue),
 assignee_id uuid references auth.users(id) on delete set null,
 received_at timestamptz not null,response_due_at timestamptz not null,first_response_at timestamptz,
 resolved_at timestamptz,updated_at timestamptz not null default now(),version integer not null default 1,
 unique(source_type,source_id)
);
create index contact_center_tickets_assignee_idx on public.contact_center_tickets(assignee_id);
create index contact_center_tickets_queue_idx on public.contact_center_tickets(queue);
create index contact_center_tickets_work_idx on public.contact_center_tickets(status,response_due_at);
create table public.contact_center_events (
 id uuid primary key default gen_random_uuid(),
 ticket_id uuid not null references public.contact_center_tickets(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 kind text not null check(kind in ('intake','update','note','reply')),
 body text not null check(length(btrim(body)) between 1 and 5000),created_at timestamptz not null default now()
);
create index contact_center_events_ticket_idx on public.contact_center_events(ticket_id,created_at);
create index contact_center_events_actor_idx on public.contact_center_events(actor_id);
alter table public.contact_center_rules enable row level security;
alter table public.contact_center_tickets enable row level security;
alter table public.contact_center_events enable row level security;
revoke all on public.contact_center_rules,public.contact_center_tickets,public.contact_center_events from public,anon,authenticated;
grant select on public.contact_center_rules,public.contact_center_tickets,public.contact_center_events to authenticated;
grant all on public.contact_center_rules,public.contact_center_tickets,public.contact_center_events to service_role;
create policy contact_center_rules_admin on public.contact_center_rules for select to authenticated
 using(exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin'));
create policy contact_center_tickets_admin on public.contact_center_tickets for select to authenticated
 using(exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin'));
create policy contact_center_events_admin on public.contact_center_events for select to authenticated
 using(exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin'));

create function public.contact_center_intake(p_table text,r jsonb) returns void language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare category text; address text; title text; q text;
 source text; received timestamptz; rule public.contact_center_rules; ticket uuid;
begin
 if p_table='email_ingestions' then
  if r->'ai_extraction'->>'source' is distinct from 'public_admin_email' then return; end if;
  source:='email';category:=coalesce(r->'ai_extraction'->>'category','');
  address:=split_part(lower(r->>'to_address'),'@',1);title:=coalesce(r->>'subject','');received:=(r->>'received_at')::timestamptz;
 elsif p_table='contact_submissions' then
  source:='contact';category:=r->>'category';title:='';received:=(r->>'created_at')::timestamptz;
 else
  if r->>'content_type' not in ('feedback','correction') then return; end if;
  source:='report';category:=coalesce(r->'data'->>'category','');title:=coalesce(r->'data'->>'title','');received:=(r->>'submitted_at')::timestamptz;
 end if;
 category:=lower(coalesce(category,'')||' '||coalesce(address,'')||' '||title);
 q:=case when category ~ '(safety|security|abuse|harassment|bedrohung|belästigung)' then 'safety'
  when category ~ '(legal|dmca|privacy|datenschutz|copyright)' then 'legal'
  when category ~ '(bug|technical|error|fehler)' then 'technical'
  when category ~ '(partner|business|press|presse)' then 'partnerships' else 'general' end;
 select * into rule from public.contact_center_rules where queue=q and enabled;
 if not found then select * into rule from public.contact_center_rules where queue='general'; end if;
 insert into public.contact_center_tickets(source_type,source_id,queue,priority,received_at,response_due_at,status,resolved_at)
 values(source,(r->>'id')::uuid,rule.queue,rule.priority,received,received+make_interval(hours=>rule.response_hours),
  case when r->>'feedback_status'='done' then 'resolved' else 'open' end,case when r->>'feedback_status'='done' then now() end)
 on conflict(source_type,source_id) do nothing returning id into ticket;
 if ticket is not null then insert into public.contact_center_events(ticket_id,kind,body)
  values(ticket,'intake','Automatically routed to '||rule.label||' · '||rule.priority||' priority · '||rule.response_hours||'h first-response target'); end if;
 return;
end $$;
revoke all on function public.contact_center_intake(text,jsonb) from public,anon,authenticated;
grant execute on function public.contact_center_intake(text,jsonb) to service_role;
create function public.contact_center_capture() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin perform public.contact_center_intake(tg_table_name,to_jsonb(new)); return new; end $$;
revoke all on function public.contact_center_capture() from public,anon,authenticated;
create trigger contact_center_email after insert or update of ai_extraction on public.email_ingestions for each row execute function public.contact_center_capture();
create trigger contact_center_contact after insert on public.contact_submissions for each row execute function public.contact_center_capture();
create trigger contact_center_report after insert or update of content_type on public.community_submissions for each row execute function public.contact_center_capture();
-- Backfill without firing unrelated source-update automations.
select public.contact_center_intake('email_ingestions',to_jsonb(e)) from public.email_ingestions e where ai_extraction->>'source'='public_admin_email';
select public.contact_center_intake('contact_submissions',to_jsonb(c)) from public.contact_submissions c;
select public.contact_center_intake('community_submissions',to_jsonb(s)) from public.community_submissions s where content_type in ('feedback','correction');
update public.contact_center_tickets t set status='resolved',resolved_at=a.archived_at from public.staff_message_archives a
 where a.source_type=t.source_type and a.source_id=t.source_id;
update public.contact_center_tickets t set first_response_at=r.sent_at from
 (select r.source_type,r.source_id,min(r.created_at) sent_at from public.staff_message_replies r join public.email_outbox o on o.id=r.outbox_id
 where o.status in ('accepted','delivered') group by r.source_type,r.source_id) r where t.source_type=r.source_type and t.source_id=r.source_id;

create function public.contact_center_reply_delivered() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare r public.staff_message_replies; t public.contact_center_tickets;
begin
 if new.status not in ('accepted','delivered') or old.status in ('accepted','delivered') then return new; end if;
 select * into r from public.staff_message_replies where outbox_id=new.id;
 if not found then return new; end if;
 update public.contact_center_tickets set first_response_at=coalesce(first_response_at,now()),
 status=case when status='open' then 'pending' else status end,updated_at=now(),version=version+1
 where source_type=r.source_type and source_id=r.source_id returning * into t;
 if found then insert into public.contact_center_events(ticket_id,actor_id,kind,body)
 values(t.id,r.sender_id,'reply','Reply accepted for delivery; first-response target fulfilled.'); end if;
 return new;
end $$;
revoke all on function public.contact_center_reply_delivered() from public,anon,authenticated;
create trigger contact_center_delivery after update of status on public.email_outbox for each row execute function public.contact_center_reply_delivered();

create function public.contact_center_update(p_id uuid,p_version integer,p_patch jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare t public.contact_center_tickets; actor uuid:=(select auth.uid()); summary text;
begin
 if not exists(select 1 from public.user_roles where user_id=actor and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 select * into t from public.contact_center_tickets where id=p_id for update;
 if not found then raise exception 'ticket_not_found'; end if;
 if t.version<>p_version then raise exception 'Ticket changed. Refresh and try again.' using errcode='40001'; end if;
 if p_patch is null or p_patch='{}'::jsonb or p_patch - array['status','priority','queue','assignee_id'] <> '{}'::jsonb then raise exception 'invalid_patch'; end if;
 if p_patch ? 'assignee_id' and p_patch->>'assignee_id' is not null and not exists(
 select 1 from public.user_roles where user_id=(p_patch->>'assignee_id')::uuid and role='admin') then raise exception 'assignee_must_be_admin'; end if;
 update public.contact_center_tickets set
 status=case when p_patch ? 'status' then p_patch->>'status' else status end,
 priority=case when p_patch ? 'priority' then p_patch->>'priority' else priority end,
 queue=case when p_patch ? 'queue' then p_patch->>'queue' else queue end,
 assignee_id=case when p_patch ? 'assignee_id' then (p_patch->>'assignee_id')::uuid else assignee_id end,
 resolved_at=case when p_patch->>'status'='resolved' then now() when p_patch->>'status' in ('open','pending') then null else resolved_at end,
 updated_at=now(),version=version+1 where id=p_id;
 summary:=concat_ws(' · ',case when p_patch ? 'status' then 'Status: '||t.status||' → '||(p_patch->>'status') end,
 case when p_patch ? 'priority' then 'Priority: '||t.priority||' → '||(p_patch->>'priority') end,
 case when p_patch ? 'queue' then 'Queue: '||t.queue||' → '||(p_patch->>'queue') end,
 case when p_patch ? 'assignee_id' then 'Assignment updated' end);
 insert into public.contact_center_events(ticket_id,actor_id,kind,body) values(p_id,actor,'update',summary);
 if p_patch->>'status'='resolved' then
  insert into public.staff_message_archives(source_type,source_id,archived_by) values(t.source_type,t.source_id,actor) on conflict do nothing;
 elsif p_patch->>'status' in ('open','pending') then
  delete from public.staff_message_archives where source_type=t.source_type and source_id=t.source_id;
 end if;
end $$;
revoke all on function public.contact_center_update(uuid,integer,jsonb) from public,anon;
grant execute on function public.contact_center_update(uuid,integer,jsonb) to authenticated;
create function public.contact_center_note(p_id uuid,p_body text) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 insert into public.contact_center_events(ticket_id,actor_id,kind,body) values(p_id,(select auth.uid()),'note',btrim(p_body));
end $$;
revoke all on function public.contact_center_note(uuid,text) from public,anon;
grant execute on function public.contact_center_note(uuid,text) to authenticated;
create function public.contact_center_rule_update(p_queue text,p_priority text,p_hours integer,p_enabled boolean)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 if p_queue='general' and not p_enabled then raise exception 'General support is the fallback queue.'; end if;
 update public.contact_center_rules set priority=p_priority,response_hours=p_hours,enabled=p_enabled where queue=p_queue;
 if not found then raise exception 'rule_not_found'; end if;
end $$;
revoke all on function public.contact_center_rule_update(text,text,integer,boolean) from public,anon;
grant execute on function public.contact_center_rule_update(text,text,integer,boolean) to authenticated;

-- Original content joins happen inside an explicitly admin-authorized RPC.
create function public.contact_center_list(p_search text default '',p_view text default 'active',p_queue text default 'all',p_source text default 'all',p_page integer default 0,p_ticket uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 with tickets as (
 select t.*,
 coalesce(e.subject,case when c.id is not null then 'Contact: '||c.category end,s.data->>'title','Untitled request') subject,
 coalesce(e.from_address,c.name,s.data->>'contact_email',case when s.submitted_by is not null then 'Registered member' else 'Anonymous' end) sender,
 coalesce(e.ai_extraction->>'reply_to',e.from_address,c.email,s.data->>'contact_email','') reply_address,
 coalesce(e.to_address,'') to_address,coalesce(e.body_text,c.message,s.data->>'description',s.data->>'message','') body,
 (coalesce(e.ai_extraction->>'reply_to',e.from_address,c.email,nullif(s.data->>'contact_email','')) is not null or s.submitted_by is not null) can_reply,
 coalesce(s.github_issue_url,'') issue_url,coalesce(p.display_name,p.username,'Unassigned') assignee_name
 from public.contact_center_tickets t
 left join public.email_ingestions e on t.source_type='email' and e.id=t.source_id
 left join public.contact_submissions c on t.source_type='contact' and c.id=t.source_id
 left join public.community_submissions s on t.source_type='report' and s.id=t.source_id
 left join public.profiles p on p.user_id=t.assignee_id
 where e.id is not null or c.id is not null or s.id is not null
 ), filtered as (
 select * from tickets where (p_ticket is null or id=p_ticket) and (p_queue='all' or queue=p_queue) and (p_source='all' or source_type=p_source) and
 (case p_view when 'active' then status<>'resolved' when 'mine' then assignee_id=(select auth.uid()) and status<>'resolved'
 when 'unassigned' then assignee_id is null and status<>'resolved'
 when 'overdue' then status<>'resolved' and first_response_at is null and response_due_at<now()
 when 'all' then true else status=p_view end) and
 (p_search='' or concat_ws(' ',number::text,subject,sender,body,reply_address) ilike '%'||left(p_search,200)||'%')
 ), page as (
 select * from filtered order by case priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
 response_due_at,number limit 50 offset greatest(0,least(p_page,10000))*50
 )
 select jsonb_build_object('tickets',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'::jsonb),
 'total',(select count(*) from filtered),'counts',(select jsonb_build_object(
 'active',count(*) filter(where status<>'resolved'),'mine',count(*) filter(where assignee_id=(select auth.uid()) and status<>'resolved'),
 'unassigned',count(*) filter(where assignee_id is null and status<>'resolved'),'open',count(*) filter(where status='open'),
 'pending',count(*) filter(where status='pending'),'resolved',count(*) filter(where status='resolved'),'all',count(*),
 'overdue',count(*) filter(where status<>'resolved' and first_response_at is null and response_due_at<now())) from tickets)) into result;
 return result;
end $$;
revoke all on function public.contact_center_list(text,text,text,text,integer,uuid) from public,anon;
grant execute on function public.contact_center_list(text,text,text,text,integer,uuid) to authenticated;

create function public.contact_center_replies(p_ticket uuid) returns table(
 id uuid,source_type text,source_id uuid,sender_id uuid,recipient text,from_address text,
 subject text,body text,created_at timestamptz,delivery_status text,last_error text
) language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 return query select r.id,r.source_type,r.source_id,r.sender_id,r.recipient,r.from_address,r.subject,r.body,r.created_at,o.status,o.last_error
 from public.staff_message_replies r join public.contact_center_tickets t on t.source_type=r.source_type and t.source_id=r.source_id
 join public.email_outbox o on o.id=r.outbox_id where t.id=p_ticket order by r.created_at;
end $$;
revoke all on function public.contact_center_replies(uuid) from public,anon;
grant execute on function public.contact_center_replies(uuid) to authenticated;

-- Keep legacy archive/report controls consistent during the transition.
create function public.contact_center_legacy_sync() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare source text; source_key uuid; next_status text; ticket uuid;
begin
 if tg_table_name='staff_message_archives' then
  if tg_op='DELETE' then source:=old.source_type;source_key:=old.source_id;next_status:='open';
  else source:=new.source_type;source_key:=new.source_id;next_status:='resolved'; end if;
 else source:='report';source_key:=new.id;next_status:=case when new.feedback_status='done' then 'resolved' else 'open' end;
 end if;
 if tg_op='DELETE' and not exists(select 1 from public.contact_center_tickets where source_type=source and source_id=source_key and status='resolved') then return null; end if;
 update public.contact_center_tickets set status=next_status,resolved_at=case when next_status='resolved' then now() end,
 updated_at=now(),version=version+1 where source_type=source and source_id=source_key and status<>next_status returning id into ticket;
 if ticket is not null then insert into public.contact_center_events(ticket_id,actor_id,kind,body)
 values(ticket,(select auth.uid()),'update','Status synchronized from source: '||next_status); end if;
 return null;
end $$;
revoke all on function public.contact_center_legacy_sync() from public,anon,authenticated;
create trigger contact_center_archive_sync after insert or delete on public.staff_message_archives for each row execute function public.contact_center_legacy_sync();
create trigger contact_center_report_sync after update of feedback_status on public.community_submissions
 for each row when(old.feedback_status is distinct from new.feedback_status) execute function public.contact_center_legacy_sync();

-- Source erasure also removes private notes; content is never retained as an orphan.
create function public.contact_center_source_deleted() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
 delete from public.contact_center_tickets where source_id=old.id and source_type=case tg_table_name
 when 'email_ingestions' then 'email' when 'contact_submissions' then 'contact' else 'report' end;
 return old;
end $$;
revoke all on function public.contact_center_source_deleted() from public,anon,authenticated;
create trigger contact_center_email_deleted after delete on public.email_ingestions for each row execute function public.contact_center_source_deleted();
create trigger contact_center_contact_deleted after delete on public.contact_submissions for each row execute function public.contact_center_source_deleted();
create trigger contact_center_report_deleted after delete on public.community_submissions for each row execute function public.contact_center_source_deleted();
