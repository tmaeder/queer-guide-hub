alter table public.contact_center_tickets
  drop constraint contact_center_tickets_status_check,
  add constraint contact_center_tickets_status_check check (status in ('open','pending','resolved','spam'));

create or replace function public.contact_center_update(p_id uuid,p_version integer,p_patch jsonb)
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
 resolved_at=case when p_patch->>'status' in ('resolved','spam') then now() when p_patch->>'status' in ('open','pending') then null else resolved_at end,
 updated_at=now(),version=version+1 where id=p_id;
 summary:=concat_ws(' · ',case when p_patch ? 'status' then 'Status: '||t.status||' → '||(p_patch->>'status') end,
 case when p_patch ? 'priority' then 'Priority: '||t.priority||' → '||(p_patch->>'priority') end,
 case when p_patch ? 'queue' then 'Queue: '||t.queue||' → '||(p_patch->>'queue') end,
 case when p_patch ? 'assignee_id' then 'Assignment updated' end);
 insert into public.contact_center_events(ticket_id,actor_id,kind,body) values(p_id,actor,'update',summary);
 if p_patch->>'status' in ('resolved','spam') then
  insert into public.staff_message_archives(source_type,source_id,archived_by) values(t.source_type,t.source_id,actor) on conflict do nothing;
 elsif p_patch->>'status' in ('open','pending') then
  delete from public.staff_message_archives where source_type=t.source_type and source_id=t.source_id;
 end if;
end $$;

create or replace function public.contact_center_legacy_sync() returns trigger language plpgsql security definer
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
 updated_at=now(),version=version+1 where source_type=source and source_id=source_key and status not in (next_status,'spam') returning id into ticket;
 if ticket is not null then insert into public.contact_center_events(ticket_id,actor_id,kind,body)
 values(ticket,(select auth.uid()),'update','Status synchronized from source: '||next_status); end if;
 return null;
end $$;

create or replace function public.contact_center_list(p_search text default '',p_view text default 'active',p_queue text default 'all',p_source text default 'all',p_page integer default 0,p_ticket uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
 q text:=lower(extensions.unaccent(btrim(regexp_replace(left(coalesce(p_search,''),200),'[[:space:]]+',' ','g'))));
 terms text[];
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 terms:=regexp_split_to_array(q,'[[:space:]]+');
 with tickets as (
 select t.*,
 coalesce(e.subject,case when c.id is not null then 'Contact: '||c.category end,s.data->>'title','Untitled request') subject,
 coalesce(e.from_address,c.name,s.data->>'contact_email',case when s.submitted_by is not null then 'Registered member' else 'Anonymous' end) sender,
 coalesce(e.ai_extraction->>'reply_to',e.from_address,c.email,s.data->>'contact_email','') reply_address,
 coalesce(e.to_address,'') to_address,coalesce(e.body_text,c.message,s.data->>'description',s.data->>'message','') body,
 (coalesce(e.ai_extraction->>'reply_to',e.from_address,c.email,nullif(s.data->>'contact_email','')) is not null or s.submitted_by is not null) can_reply,
 coalesce(s.github_issue_url,'') issue_url,coalesce(p.display_name,p.username,'Unassigned') assignee_name,
 lower(extensions.unaccent(coalesce(e.subject,case when c.id is not null then 'Contact: '||c.category end,s.data->>'title',''))) subject_search,
 lower(extensions.unaccent(concat_ws(' ',e.from_address,c.name,c.email,s.data->>'contact_email',p.display_name,p.username))) contact_search,
 lower(extensions.unaccent(concat_ws(' ',t.number::text,t.id::text,e.subject,c.category,s.data->>'title',e.ai_extraction->>'reply_to',e.from_address,c.name,c.email,s.data->>'contact_email',e.to_address,e.body_text,c.message,s.data->>'description',s.data->>'message',p.display_name,p.username,t.queue,t.status,t.priority))) source_search,
 lower(extensions.unaccent(case when q<>'' then concat_ws(' ',
 (select string_agg(ev.body,' ') from public.contact_center_events ev where ev.ticket_id=t.id and ev.kind='note'),
 (select string_agg(r.body,' ') from public.staff_message_replies r where r.source_type=t.source_type and r.source_id=t.source_id)) else '' end)) history_search
 from public.contact_center_tickets t
 left join public.email_ingestions e on t.source_type='email' and e.id=t.source_id
 left join public.contact_submissions c on t.source_type='contact' and c.id=t.source_id
 left join public.community_submissions s on t.source_type='report' and s.id=t.source_id
 left join public.profiles p on p.user_id=t.assignee_id
 where e.id is not null or c.id is not null or s.id is not null
 ), filtered as (
 select * from tickets where (p_ticket is null or id=p_ticket) and (p_queue='all' or queue=p_queue) and (p_source='all' or source_type=p_source) and
 (case p_view when 'active' then status in ('open','pending') when 'mine' then assignee_id=(select auth.uid()) and status in ('open','pending')
 when 'unassigned' then assignee_id is null and status in ('open','pending')
 when 'overdue' then status in ('open','pending') and first_response_at is null and response_due_at<now()
 when 'all' then true else status=p_view end) and
 (q='' or case when q ~ '^#?[0-9]+$' then number::text=coalesce(nullif(ltrim(ltrim(q,'#'),'0'),''),'0')
 else not exists(select 1 from unnest(terms) term where strpos(source_search||' '||history_search,term)=0) end)
 ), ranked as (
 select *, case when q='' then 0 when number::text=ltrim(q,'#') then 0
 when subject_search=q then 1 when contact_search=q then 2
 when strpos(subject_search,q)>0 then 3 when strpos(contact_search,q)>0 then 4
 when not exists(select 1 from unnest(terms) term where strpos(source_search,term)=0) then 5 else 6 end search_rank,
 q<>'' and exists(select 1 from unnest(terms) term where strpos(source_search,term)=0) matched_history
 from filtered
 ), page as (
 select * from ranked order by search_rank, case priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
 response_due_at,number limit 50 offset greatest(0,least(p_page,10000))*50
 )
 select jsonb_build_object('tickets',coalesce((select jsonb_agg(to_jsonb(page)-array['subject_search','contact_search','source_search','history_search','search_rank']) from page),'[]'::jsonb),
 'total',(select count(*) from filtered),'counts',(select jsonb_build_object(
 'active',count(*) filter(where status in ('open','pending')),'mine',count(*) filter(where assignee_id=(select auth.uid()) and status in ('open','pending')),
 'unassigned',count(*) filter(where assignee_id is null and status in ('open','pending')),'open',count(*) filter(where status='open'),
 'pending',count(*) filter(where status='pending'),'resolved',count(*) filter(where status='resolved'),'spam',count(*) filter(where status='spam'),'all',count(*),
 'overdue',count(*) filter(where status in ('open','pending') and first_response_at is null and response_due_at<now())) from tickets)) into result;
 return result;
end $$;
