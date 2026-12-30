-- One read model for the ticket and directory entry points. Explicit links win.
create or replace function public.inbox_contact_timeline(
 p_id uuid default null, p_member uuid default null, p_org uuid default null,
 p_filter text default 'all', p_page integer default 0, p_ticket uuid default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
 actor uuid := public.crm_require_admin();
 member uuid := p_member;
 org uuid := p_org;
 rel uuid := p_id;
 address_key text;
 result jsonb;
begin
 if num_nonnulls(p_ticket,p_id,p_member,p_org)<>1 then raise exception 'Choose one record'; end if;
 if p_ticket is not null then
   select l.relationship_id,coalesce(c.user_id,s.submitted_by),
     nullif(lower(btrim(coalesce(e.from_address,c.email,s.data->>'contact_email'))),'')
   into strict rel,member,address_key
   from public.contact_center_tickets t
   left join public.crm_ticket_links l on l.ticket_id=t.id
   left join public.email_ingestions e on t.source_type='email' and e.id=t.source_id
   left join public.contact_submissions c on t.source_type='contact' and c.id=t.source_id
   left join public.community_submissions s on t.source_type='report' and s.id=t.source_id
   where t.id=p_ticket;
   -- Never infer identity by display name, AI extraction or partial address.
   if rel is null and member is null and address_key is not null then
     with candidates as (
       select r.id as rid,u.id as uid,null::uuid as oid from auth.users u
         left join public.crm_relationships r on r.member_id=u.id where lower(btrim(u.email))=address_key
       union all select r.id,null,o.id from public.organizations o
         left join public.crm_relationships r on r.organization_id=o.id
         where o.duplicate_of_id is null and lower(btrim(o.email))=address_key
       union all select c.relationship_id,null,null from public.crm_contacts c where lower(btrim(c.email))=address_key
     )
     select (array_agg(rid))[1],(array_agg(uid))[1],(array_agg(oid))[1] into rel,member,org
     from candidates having count(distinct coalesce(rid,uid,oid))=1;
   end if;
 end if;
 if rel is null then
   select id into rel from public.crm_relationships where member_id=member or organization_id=org;
 end if;
 if rel is not null then
   select r.member_id,r.organization_id into strict member,org from public.crm_relationships r where r.id=rel;
   address_key:=null;
 end if;
 with addresses as (
   select address_key address where member is null and org is null
   union select lower(btrim(u.email)) from auth.users u where u.id=member
   union select lower(btrim(o.email)) from public.organizations o where o.id=org
   union select lower(btrim(c.email)) from public.crm_contacts c where c.relationship_id=rel
 ), sources as (
   select t.id,t.number,t.status,t.received_at,l.relationship_id,
     coalesce(c.user_id,s.submitted_by) as user_id,
     coalesce(e.from_address,c.email,s.data->>'contact_email') as sender,
     coalesce(e.subject,'Contact: '||c.category,s.data->>'title','Request') as subject,
     coalesce(e.body_text,c.message,s.data->>'description',s.data->>'message') as body
   from public.contact_center_tickets t
   left join public.crm_ticket_links l on l.ticket_id=t.id
   left join public.email_ingestions e on t.source_type='email' and e.id=t.source_id
   left join public.contact_submissions c on t.source_type='contact' and c.id=t.source_id
   left join public.community_submissions s on t.source_type='report' and s.id=t.source_id
 ), tickets as (
   select * from sources where id=p_ticket or relationship_id=rel or
     (relationship_id is null and (user_id=member or (user_id is null and
       lower(btrim(sender)) in (select address from addresses where address<>''))))
 ), events as (
   select a.id,a.created_at,a.actor_id,
     case when a.kind='note' then 'notes' when a.kind like 'ticket_%' then 'tickets'
       when a.kind='updated' and a.body ~ '(^| · )(Follow-up|Next step):' then 'follow-ups' else 'changes' end as category,
     case when a.kind='updated' and a.body ~ '(^| · )(Follow-up|Next step):' then 'follow_up' else a.kind end as kind,
     a.body,null::text as subject,null::text as recipient,null::text as status,
     null::timestamptz as accepted_at,null::timestamptz as delivered_at,null::uuid as ticket_id
   from public.crm_activity a where a.relationship_id=rel
   union all
   select t.id,t.received_at,null,'messages','inbound',t.body,'#'||t.number||' · '||t.subject,t.sender,t.status,null,null,t.id
   from tickets t
   union all
   select e.id,e.created_at,e.actor_id,case when e.kind='note' then 'notes' else 'tickets' end,
     case when e.kind='note' then 'ticket_note' else 'ticket_event' end,e.body,
     'Ticket #'||t.number||' · '||case e.kind when 'note' then 'Private note' when 'intake' then 'Routing'
       when 'reply' then 'Reply' else 'Updated' end,null,null,null,null,t.id
   from tickets t join public.contact_center_events e on e.ticket_id=t.id
   union all
   select o.id,o.created_at,r.sender_id,'messages',
     case when r.id is not null then 'reply' when o.template_key='mailbox_message' then 'mail'
       when o.campaign_id is not null then 'campaign' else 'automatic' end,
     case when r.id is not null then r.body
       when o.template_key in ('welcome','listing_claim_status','listing_claim_outreach') or o.campaign_id is not null
       then regexp_replace(o.payload->>'text','https?://[^[:space:]]+','[link]','gi') end,
     coalesce(r.subject,case when o.template_key in ('welcome','listing_claim_status','listing_claim_outreach')
       or o.campaign_id is not null then o.payload->>'subject' end,replace(o.template_key,'_',' '),o.category),
     o.recipient_email,o.status,o.accepted_at,o.delivered_at,t.id
   from public.email_outbox o left join public.staff_message_replies r on r.outbox_id=o.id
     left join public.contact_center_tickets t on t.source_type=r.source_type and t.source_id=r.source_id
   where o.erased_at is null and (t.id in (select id from tickets) or o.recipient_user_id=member
     or (o.recipient_user_id is null and lower(btrim(o.recipient_email)) in (select address from addresses where address<>'')))
   union all
   select n.id,n.created_at,null,'messages','notification',n.content,n.title,null,
     case when n.read then 'read' else 'unread' end,null,null,null
   from public.notifications n where n.user_id=member and n.type in ('system','submission_update','event_reminder')
 ), filtered as (
   select * from events where p_filter='all' or category=p_filter or (p_filter='tickets' and ticket_id is not null)
 ), page as (
   select * from filtered order by created_at desc,id,kind limit 25 offset greatest(0,p_page)::bigint*25
 )
 select jsonb_build_object('reminder',(select jsonb_build_object('date',follow_up_on,'step',next_step)
     from public.crm_relationships where id=rel and (follow_up_on is not null or next_step is not null)),
   'total',(select count(*) from filtered),
   'rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id,kind) from page),'[]'::jsonb))
 into result;
 return result;
end;
$$;
revoke all on function public.inbox_contact_timeline(uuid,uuid,uuid,text,integer,uuid) from public,anon;
grant execute on function public.inbox_contact_timeline(uuid,uuid,uuid,text,integer,uuid) to authenticated;
