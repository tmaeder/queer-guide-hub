-- Resolve addresses on the server. Never copy mail payloads or secrets into CRM.
create or replace function public.crm_history(
 p_id uuid default null, p_member uuid default null, p_org uuid default null,
 p_filter text default 'all', p_page integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
 actor uuid := public.crm_require_admin();
 member uuid := p_member;
 org uuid := p_org;
 result jsonb;
begin
 if p_id is not null then
   select r.member_id,r.organization_id into strict member,org from public.crm_relationships r where r.id=p_id;
 elsif member is not null and org is not null then
   raise exception 'Choose one record';
 end if;
 with addresses as (
   select lower(btrim(u.email)) address from auth.users u where u.id=member
   union select lower(btrim(o.email)) from public.organizations o where o.id=org
   union select lower(btrim(c.email)) from public.crm_contacts c where c.relationship_id=p_id
 ), events as (
   select a.id,a.created_at,a.actor_id,
     case when a.kind='note' then 'notes' when a.kind like 'ticket_%' then 'tickets' else 'changes' end as category,
     a.kind,a.body,null::text as subject,null::text as recipient,null::text as status,
     null::timestamptz as accepted_at,null::timestamptz as delivered_at,null::uuid as ticket_id
   from public.crm_activity a where a.relationship_id=p_id
   union all
   select e.id,e.created_at,e.actor_id,'tickets','ticket_event',e.body,
     'Ticket #'||t.number||' · '||case e.kind when 'note' then 'Private note' when 'intake' then 'Received'
       when 'reply' then 'Reply' else 'Updated' end,null,null,null,null,t.id
   from public.crm_ticket_links l join public.contact_center_tickets t on t.id=l.ticket_id
     join public.contact_center_events e on e.ticket_id=t.id where l.relationship_id=p_id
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
   where o.erased_at is null and (o.recipient_user_id=member
     or (o.recipient_user_id is null and lower(btrim(o.recipient_email)) in (select address from addresses where address<>'')))
   union all
   select n.id,n.created_at,null,'messages','notification',n.content,n.title,null,
     case when n.read then 'read' else 'unread' end,null,null,null
   from public.notifications n where n.user_id=member and n.type in ('system','submission_update','event_reminder')
 ), filtered as (
   select * from events where p_filter='all' or category=p_filter
 ), page as (
   select * from filtered order by created_at desc,id,kind limit 25 offset greatest(0,p_page)::bigint*25
 )
 select jsonb_build_object('total',(select count(*) from filtered),
   'rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id,kind) from page),'[]'::jsonb))
 into result;
 return result;
end;
$$;
revoke all on function public.crm_history(uuid,uuid,uuid,text,integer) from public,anon;
grant execute on function public.crm_history(uuid,uuid,uuid,text,integer) to authenticated;

create or replace function public.crm_ticket_link(p_id uuid, p_ticket uuid, p_remove boolean default false)
returns void language plpgsql security definer set search_path = pg_catalog,public as $$
declare actor uuid := public.crm_require_admin(); changed integer;
begin
  -- Serializes competing link/unlink operations without changing ticket state.
  perform 1 from public.contact_center_tickets where id = p_ticket for update;
  if not found then raise exception 'Ticket no longer available'; end if;
  if p_remove then
    delete from public.crm_ticket_links where ticket_id = p_ticket and relationship_id = p_id;
    get diagnostics changed = row_count;
  else
    insert into public.crm_ticket_links(ticket_id,relationship_id) values (p_ticket,p_id)
    on conflict (ticket_id) do nothing;
    get diagnostics changed = row_count;
    if not exists (select 1 from public.crm_ticket_links where ticket_id = p_ticket and relationship_id = p_id) then
      raise exception 'Ticket already belongs to another relationship';
    end if;
  end if;
  if changed > 0 then
    insert into public.crm_activity(relationship_id,actor_id,kind,body)
    select p_id,actor,case when p_remove then 'ticket_unlinked' else 'ticket_linked' end,
      'Ticket #'||number||' · '||queue||' · '||status from public.contact_center_tickets where id=p_ticket;
  end if;
end;
$$;

create or replace function public.crm_save(p_values jsonb, p_id uuid default null, p_version integer default null,
  p_ticket uuid default null)
returns uuid language plpgsql security definer set search_path = pg_catalog,public as $$
declare actor uuid := public.crm_require_admin();
  member uuid := (p_values->>'member_id')::uuid;
  org uuid := (p_values->>'organization_id')::uuid;
  owner uuid := (p_values->>'owner_id')::uuid;
  label text := btrim(p_values->>'name');
  next_stage text := coalesce(p_values->>'stage','new');
  due date := (p_values->>'follow_up_on')::date;
  step text := nullif(btrim(p_values->>'next_step'),'');
  previous public.crm_relationships;
  saved_id uuid;
begin
  if owner is not null and not exists (select 1 from public.user_roles where user_id = owner and role = 'admin') then
    raise exception 'Choose a current administrator as owner';
  end if;
  if p_id is not null then
    select * into previous from public.crm_relationships where id = p_id for update;
    if not found or previous.version is distinct from p_version then
      raise exception 'Relationship changed. Reload before saving.';
    end if;
  end if;
  if org is not null and org is distinct from previous.organization_id
    and not exists (select 1 from public.organizations where id = org and duplicate_of_id is null) then
    raise exception 'Choose a current organisation';
  end if;
  if p_id is null then
    insert into public.crm_relationships(organization_id,member_id,name,stage,owner_id,follow_up_on,next_step)
    values (org,member,label,next_stage,owner,due,step) returning id into saved_id;
    insert into public.crm_activity(relationship_id,actor_id,kind,body)
    values (saved_id,actor,'created',concat_ws(' · ',label,next_stage,due,step));
    if p_ticket is not null then
      perform public.crm_ticket_link(saved_id,p_ticket);
      if nullif(btrim(p_values->>'contact_email'),'') is not null then
        perform public.crm_contact_save(saved_id,jsonb_build_object('name',label,'email',p_values->>'contact_email'));
      end if;
    end if;
  else
    saved_id := p_id;
    if row(org,member,label,next_stage,owner,due,step) is distinct from
       row(previous.organization_id,previous.member_id,previous.name,previous.stage,previous.owner_id,previous.follow_up_on,previous.next_step) then
      update public.crm_relationships set organization_id = org,member_id = member,name = label,stage = next_stage,
        owner_id = owner,follow_up_on = due,next_step = step,version = version + 1,updated_at = now()
      where id = p_id;
      insert into public.crm_activity(relationship_id,actor_id,kind,body)
      values (p_id,actor,'updated',concat_ws(' · ',
        case when org is distinct from previous.organization_id then 'Organisation changed' end,
        case when member is distinct from previous.member_id then 'Member link changed' end,
        case when label is distinct from previous.name then 'Name: '||previous.name||' → '||label end,
        case when next_stage is distinct from previous.stage then 'Stage: '||previous.stage||' → '||next_stage end,
        case when owner is distinct from previous.owner_id then 'Owner: '||coalesce((select left(coalesce(display_name,username),80) from public.profiles where user_id=owner),case when owner is null then 'unassigned' else 'staff' end) end,
        case when due is distinct from previous.follow_up_on then 'Follow-up: '||coalesce(previous.follow_up_on::text,'none')||' → '||coalesce(due::text,'cleared') end,
        case when step is distinct from previous.next_step then 'Next step: '||coalesce(previous.next_step,'none')||' → '||coalesce(step,'cleared') end));
    end if;
  end if;
  return saved_id;
exception when unique_violation then
  if member is not null and exists (select 1 from public.crm_relationships where member_id = member and id is distinct from p_id) then
    raise exception 'Member already has a relationship';
  end if;
  raise exception 'Organisation already has a relationship';
end;
$$;

create or replace function public.crm_contact_save(p_relationship uuid,p_values jsonb,p_contact uuid default null,
  p_version integer default null,p_remove boolean default false)
returns void language plpgsql security definer set search_path = pg_catalog,public as $$
declare actor uuid := public.crm_require_admin();
  label text := btrim(p_values->>'name');
  address text := nullif(lower(btrim(p_values->>'email')),'');
  job text := nullif(btrim(p_values->>'role'),'');
  action text;
  prior public.crm_contacts;
begin
  if p_contact is not null then
    select * into prior from public.crm_contacts where id=p_contact and relationship_id=p_relationship for update;
  end if;
  if p_contact is null and not p_remove then
    insert into public.crm_contacts(relationship_id,name,email,role) values (p_relationship,label,address,job);
    action := 'contact_added';
  elsif p_remove then
    delete from public.crm_contacts where id = p_contact and relationship_id = p_relationship and version = p_version;
    if not found then raise exception 'Contact changed. Reload before removing.'; end if;
    action := 'contact_removed';
  else
    update public.crm_contacts set name = label,email = address,role = job,version = version + 1
    where id = p_contact and relationship_id = p_relationship and version = p_version;
    if not found then raise exception 'Contact changed. Reload before saving.'; end if;
    action := 'contact_updated';
  end if;
  insert into public.crm_activity(relationship_id,actor_id,kind,body)
  values (p_relationship,actor,action,case when p_remove then prior.name else concat_ws(' · ',
    case when prior.name <> label then prior.name||' → '||label else label end,
    case when prior.role is not null and prior.role is distinct from job then prior.role||' → '||coalesce(job,'role removed') else job end,
    case when prior.id is not null and prior.email is distinct from address then 'Email changed' end) end);
exception when unique_violation then
  raise exception 'Email already belongs to a contact on this relationship';
end;
$$;

-- Find organisations by sender address before a relationship exists.
-- Read through canonical IDs. Never manufacture a CRM row just to browse a directory.
create or replace function public.crm_queue(
  p_query text default '', p_view text default 'all', p_stage text default 'all',
  p_page integer default 0, p_org uuid default null, p_member uuid default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := public.crm_require_admin();
  q text := lower(btrim(left(coalesce(p_query,''),160)));
  today date := (now() at time zone 'UTC')::date;
  result jsonb;
begin
  with members as (
    select u.id, u.email, p.username, p.display_name, p.user_id is not null as has_profile
    from auth.users u left join public.profiles p on p.user_id = u.id
  ), businesses as (
    select id, name, slug, roles, claim_status, email from public.organizations where duplicate_of_id is null
  ), matches as (
    select r.id as relationship_id, coalesce(r.member_id,m.id) as member_id,
      coalesce(r.organization_id,o.id) as organization_id,
      coalesce(nullif(r.name,''), nullif(o.name,''),nullif(m.display_name,''),nullif(m.username,''),'Member') as name,
      o.name as organization_name, o.slug, o.roles, o.claim_status, coalesce(m.email,o.email) as email, m.has_profile,
      r.stage, r.owner_id, r.follow_up_on, r.next_step, r.updated_at,
      (r.follow_up_on <= today and r.stage <> 'closed') as due
    from public.crm_relationships r
    full join members m on m.id = r.member_id
    full join businesses o on o.id = r.organization_id
    where (p_org is null or coalesce(r.organization_id,o.id) = p_org)
      and (p_member is null or coalesce(r.member_id,m.id) = p_member)
      and (p_stage = 'all' or r.stage = p_stage)
      and (q = '' or strpos(lower(concat_ws(' ',r.name,r.next_step,o.name,o.slug,o.email,m.display_name,m.username,m.email)),q)>0
        or r.id in (select c.relationship_id from public.crm_contacts c
          where strpos(lower(concat_ws(' ',c.name,c.role,c.email)),q)>0)
        or r.id in (select a.relationship_id from public.crm_activity a
          where a.kind='note' and strpos(lower(a.body),q)>0)
        or r.id in (select l.relationship_id from public.crm_ticket_links l
          join public.contact_center_tickets t on t.id=l.ticket_id where t.number::text=ltrim(q,'#')))
  ), filtered as (
    select * from matches where case p_view
      when 'members' then member_id is not null
      when 'businesses' then organization_id is not null
      when 'due' then due
      when 'mine' then owner_id=actor and stage <> 'closed'
      when 'open' then stage <> 'closed'
      when 'tracked' then relationship_id is not null
      else true end
  ), page as (
    select * from filtered
    order by due desc nulls last, follow_up_on nulls last, updated_at desc nulls last,
      lower(name), relationship_id, member_id, organization_id
    limit 25 offset greatest(0,least(p_page,10000))*25
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by due desc nulls last,
      follow_up_on nulls last, updated_at desc nulls last, lower(name), relationship_id, member_id, organization_id) from page),'[]'::jsonb),
    'total',(select count(*) from filtered),
    'due',(select count(*) from matches where due)
  ) into result;
  return result;
end;
$$;
revoke all on function public.crm_queue(text,text,text,integer,uuid,uuid) from public,anon;
grant execute on function public.crm_queue(text,text,text,integer,uuid,uuid) to authenticated;
