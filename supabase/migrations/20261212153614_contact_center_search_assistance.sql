-- Search complete ticket context using literal, accent-insensitive terms.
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
 (case p_view when 'active' then status<>'resolved' when 'mine' then assignee_id=(select auth.uid()) and status<>'resolved'
 when 'unassigned' then assignee_id is null and status<>'resolved'
 when 'overdue' then status<>'resolved' and first_response_at is null and response_due_at<now()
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
 'active',count(*) filter(where status<>'resolved'),'mine',count(*) filter(where assignee_id=(select auth.uid()) and status<>'resolved'),
 'unassigned',count(*) filter(where assignee_id is null and status<>'resolved'),'open',count(*) filter(where status='open'),
 'pending',count(*) filter(where status='pending'),'resolved',count(*) filter(where status='resolved'),'all',count(*),
 'overdue',count(*) filter(where status<>'resolved' and first_response_at is null and response_due_at<now())) from tickets)) into result;
 return result;
end $$;
revoke all on function public.contact_center_list(text,text,text,text,integer,uuid) from public,anon;
grant execute on function public.contact_center_list(text,text,text,text,integer,uuid) to authenticated;

create table public.contact_center_content_links (
 ticket_id uuid not null references public.contact_center_tickets(id) on delete cascade,
 doc_id text not null references public.search_documents(doc_id) on delete cascade,
 added_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 primary key(ticket_id,doc_id)
);
create index contact_center_content_links_doc on public.contact_center_content_links(doc_id);
create index contact_center_content_links_actor on public.contact_center_content_links(added_by);
alter table public.contact_center_content_links enable row level security;
revoke all on public.contact_center_content_links from public,anon,authenticated;
grant select on public.contact_center_content_links to authenticated;
grant all on public.contact_center_content_links to service_role;
create policy contact_center_content_admin on public.contact_center_content_links for select to authenticated
 using(exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin'));

-- Public, non-gated editorial records only; private profiles/groups are never suggestions.
create function public.contact_center_content(p_query text default '',p_ticket uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb; q text:=btrim(left(coalesce(p_query,''),120));
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 with candidates as (
 select doc_id from public.contact_center_content_links where ticket_id=p_ticket
 union
 select doc_id from (
  select sd.doc_id from public.search_documents sd
  where length(q)>=2 and sd.search_tsv @@ plainto_tsquery('simple',extensions.unaccent(q))
  and sd.entity_type in ('venue','event','city','country','organization','news','personality','marketplace','guide')
  and not coalesce(sd.safety_gated,false) and sd.liveness_status in ('live','unknown') and nullif(sd.slug,'') is not null
  order by ts_rank(sd.search_tsv,plainto_tsquery('simple',extensions.unaccent(q))) desc,sd.doc_id limit 12
 ) hits
 ), matches as (
 select sd.doc_id,sd.entity_type,sd.entity_id,sd.title,sd.slug,sd.city,sd.country,left(sd.description,1200) description,
 exists(select 1 from public.contact_center_content_links l where l.ticket_id=p_ticket and l.doc_id=sd.doc_id) linked
 from public.search_documents sd join candidates candidate on candidate.doc_id=sd.doc_id where sd.entity_type in ('venue','event','city','country','organization','news','personality','marketplace','guide')
 and not coalesce(sd.safety_gated,false) and sd.liveness_status in ('live','unknown') and nullif(sd.slug,'') is not null

 order by linked desc,(lower(sd.title)=lower(q)) desc,sd.quality_score desc nulls last,sd.doc_id limit 12)
 select coalesce(jsonb_agg(to_jsonb(matches)),'[]'::jsonb) into result from matches;
 return result;
end $$;
revoke all on function public.contact_center_content(text,uuid) from public,anon;
grant execute on function public.contact_center_content(text,uuid) to authenticated;

create function public.contact_center_link(p_ticket uuid,p_doc text,p_remove boolean default false)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 if p_remove then delete from public.contact_center_content_links where ticket_id=p_ticket and doc_id=p_doc;
 else
  if not exists(select 1 from public.search_documents where doc_id=p_doc and entity_type in ('venue','event','city','country','organization','news','personality','marketplace','guide') and not coalesce(safety_gated,false) and liveness_status in ('live','unknown') and nullif(slug,'') is not null) then raise exception 'Public content not available'; end if;
  insert into public.contact_center_content_links(ticket_id,doc_id,added_by) values(p_ticket,p_doc,(select auth.uid())) on conflict do nothing;
 end if;
end $$;
revoke all on function public.contact_center_link(uuid,text,boolean) from public,anon;
grant execute on function public.contact_center_link(uuid,text,boolean) to authenticated;

create function public.contact_center_context(p_ticket uuid,p_actor uuid)
-- Service-only builder resolves private auth identity; public wrapper supplies auth.uid().
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare t public.contact_center_tickets; customer uuid; address text; message text; title text; sender text; account jsonb; related jsonb; content jsonb; replies jsonb; provenance text;
begin
 if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 select * into strict t from public.contact_center_tickets where id=p_ticket;
 if t.source_type='contact' then select c.user_id,c.email,c.name,c.message,'Contact: '||c.category into customer,address,sender,message,title from public.contact_submissions c where c.id=t.source_id;
 elsif t.source_type='report' then select submitted_by,data->>'contact_email',coalesce(data->>'contact_email','Registered member'),coalesce(data->>'description',data->>'message',''),coalesce(data->>'title','Report') into customer,address,sender,message,title from public.community_submissions where id=t.source_id;
 else select coalesce(ai_extraction->>'reply_to',from_address),from_address,body_text,subject into address,sender,message,title from public.email_ingestions where id=t.source_id; end if;
 provenance:=case when customer is not null then 'authenticated_submitter' else 'email_match_unverified' end;
 if customer is null and nullif(btrim(address),'') is not null then
  select id into customer from auth.users where lower(email)=lower(btrim(address)) limit 1;
 end if;
 if customer is not null then select jsonb_build_object('user_id',u.id,'display_name',coalesce(p.display_name,p.username),'username',p.username,'created_at',u.created_at,'provenance',provenance) into account from auth.users u left join public.profiles p on p.user_id=u.id where u.id=customer; end if;
 select coalesce(jsonb_agg(x),'[]'::jsonb) into related from(
 select other.id,other.number,other.status,other.received_at,
 coalesce(c.name,e.from_address,s.data->>'contact_email','Registered member') sender,
 coalesce(e.subject,case when c.id is not null then 'Contact: '||c.category end,s.data->>'title','Report') subject
 from public.contact_center_tickets other
 left join public.contact_submissions c on other.source_type='contact' and c.id=other.source_id
 left join public.email_ingestions e on other.source_type='email' and e.id=other.source_id
 left join public.community_submissions s on other.source_type='report' and s.id=other.source_id
 where other.id<>t.id and ((customer is not null and (c.user_id=customer or s.submitted_by=customer))
 or (nullif(btrim(address),'') is not null and lower(btrim(address))=lower(coalesce(c.email,e.ai_extraction->>'reply_to',e.from_address,s.data->>'contact_email',''))))
 order by other.received_at desc limit 10)x;
 select coalesce(jsonb_agg(jsonb_build_object('doc_id',sd.doc_id,'entity_type',sd.entity_type,'entity_id',sd.entity_id,'title',sd.title,'slug',sd.slug,'description',left(sd.description,1200))),'[]'::jsonb) into content
 from public.contact_center_content_links l join public.search_documents sd on sd.doc_id=l.doc_id
 where l.ticket_id=t.id and not coalesce(sd.safety_gated,false) and sd.liveness_status in ('live','unknown');
 select coalesce(jsonb_agg(x),'[]'::jsonb) into replies from(
 select r.body,r.created_at,o.status from public.staff_message_replies r join public.email_outbox o on o.id=r.outbox_id
 where r.source_type=t.source_type and r.source_id=t.source_id and o.status in ('accepted','delivered') order by r.created_at desc limit 10)x;
 return jsonb_build_object('ticket',jsonb_build_object('id',t.id,'number',t.number,'subject',title,'sender',sender,'body',message,'status',t.status,'queue',t.queue),
 'account',account,'related_tickets',related,'content',content,'replies',replies);
end $$;
revoke all on function public.contact_center_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.contact_center_context(uuid,uuid) to service_role;
create function public.contact_center_context_get(p_ticket uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin return public.contact_center_context(p_ticket,(select auth.uid())); end $$;
revoke all on function public.contact_center_context_get(uuid) from public,anon;
grant execute on function public.contact_center_context_get(uuid) to authenticated;

create table public.contact_center_drafts (
 ticket_id uuid not null references public.contact_center_tickets(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null unique,body text not null check(length(body)<=5000),locked boolean not null default false,
 updated_at timestamptz not null default now(),primary key(ticket_id,user_id)
);
create index contact_center_drafts_user on public.contact_center_drafts(user_id);
alter table public.contact_center_drafts enable row level security;
revoke all on public.contact_center_drafts from public,anon,authenticated;
grant select on public.contact_center_drafts to authenticated;
grant all on public.contact_center_drafts to service_role;
create policy contact_center_drafts_own on public.contact_center_drafts for select to authenticated
 using(user_id=(select auth.uid()) and exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin'));
create function public.contact_center_draft_save(p_ticket uuid,p_request uuid,p_body text,p_lock boolean default false)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.contact_center_drafts;
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 if p_request is null or p_body is null or length(p_body)>5000 or p_lock is null then raise exception 'invalid_draft'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_ticket::text||(select auth.uid())::text,827));
 select * into d from public.contact_center_drafts where ticket_id=p_ticket and user_id=(select auth.uid()) for update;
 if found and (d.request_id<>p_request or (d.locked and d.body<>p_body)) then raise exception 'Draft changed or reply already attempted. Reload before editing.'; end if;
 insert into public.contact_center_drafts(ticket_id,user_id,request_id,body,locked) values(p_ticket,(select auth.uid()),p_request,p_body,p_lock)
 on conflict(ticket_id,user_id) do update set body=excluded.body,locked=contact_center_drafts.locked or excluded.locked,updated_at=now();
end $$;
revoke all on function public.contact_center_draft_save(uuid,uuid,text,boolean) from public,anon;
grant execute on function public.contact_center_draft_save(uuid,uuid,text,boolean) to authenticated;
create function public.contact_center_draft_clear(p_ticket uuid,p_request uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 delete from public.contact_center_drafts where ticket_id=p_ticket and user_id=(select auth.uid()) and request_id=p_request;
end $$;
revoke all on function public.contact_center_draft_clear(uuid,uuid) from public,anon;
grant execute on function public.contact_center_draft_clear(uuid,uuid) to authenticated;
insert into public.llm_budget(caller_key,daily_cap) values('contact-center-assist',30) on conflict do nothing;
create function public.contact_center_draft_get(p_ticket uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 return (select to_jsonb(d) from public.contact_center_drafts d where ticket_id=p_ticket and user_id=(select auth.uid()));
end $$;
revoke all on function public.contact_center_draft_get(uuid) from public,anon;
grant execute on function public.contact_center_draft_get(uuid) to authenticated;
create function public.contact_center_draft_reset(p_ticket uuid,p_request uuid,p_new_request uuid) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 if p_new_request is null or exists(select 1 from public.staff_message_replies r join public.email_outbox o on o.id=r.outbox_id where r.id=p_request and o.status not in ('failed','bounced','suppressed','complained')) then raise exception 'Saved reply may still be delivered. Check delivery history before creating another reply.'; end if;
 update public.contact_center_drafts set request_id=p_new_request,locked=false,updated_at=now() where ticket_id=p_ticket and user_id=(select auth.uid()) and request_id=p_request;
 if not found then raise exception 'Draft changed. Reload before editing.'; end if;
end $$;
revoke all on function public.contact_center_draft_reset(uuid,uuid,uuid) from public,anon;
grant execute on function public.contact_center_draft_reset(uuid,uuid,uuid) to authenticated;
