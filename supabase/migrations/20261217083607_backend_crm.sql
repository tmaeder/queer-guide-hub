create table public.crm_relationships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid unique references public.organizations(id) on delete set null,
  member_id uuid unique references auth.users(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 160),
  stage text not null default 'new' check (stage in ('new','in_progress','active','closed')),
  owner_id uuid references auth.users(id) on delete set null,
  follow_up_on date,
  next_step text check (length(next_step) <= 500),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
create index crm_relationships_owner_idx on public.crm_relationships(owner_id);
create index crm_relationships_due_idx on public.crm_relationships(follow_up_on) where stage <> 'closed';

create table public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.crm_relationships(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  email text check (length(email) <= 254 and email ~ '^[^[:space:]<>@,;]+@[^[:space:]<>@,;]+[.][^[:space:]<>@,;]+$'),
  role text check (length(role) <= 120),
  version integer not null default 1
);
create index crm_contacts_relationship_idx on public.crm_contacts(relationship_id);
create unique index crm_contacts_email_idx on public.crm_contacts(relationship_id,lower(email)) where email is not null;

create table public.crm_ticket_links (
  ticket_id uuid primary key references public.contact_center_tickets(id) on delete cascade,
  relationship_id uuid not null references public.crm_relationships(id) on delete cascade
);
create index crm_ticket_links_relationship_idx on public.crm_ticket_links(relationship_id);

create table public.crm_activity (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.crm_relationships(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('created','updated','note','contact_added','contact_updated','contact_removed','ticket_linked','ticket_unlinked')),
  body text check (length(body) <= 4000),
  created_at timestamptz not null default now()
);
create index crm_activity_relationship_idx on public.crm_activity(relationship_id,created_at desc,id);
create index crm_activity_actor_idx on public.crm_activity(actor_id);

alter table public.crm_relationships enable row level security;
alter table public.crm_contacts enable row level security;
alter table public.crm_ticket_links enable row level security;
alter table public.crm_activity enable row level security;
revoke all on public.crm_relationships,public.crm_contacts,public.crm_ticket_links,public.crm_activity from public,anon,authenticated;

-- These tables are accessible through role-checked RPCs only.
create function public.crm_require_admin() returns uuid
language plpgsql stable security invoker set search_path = pg_catalog,public as $$
declare actor uuid := auth.uid();
begin
  if not exists (select 1 from public.user_roles where user_id = actor and role = 'admin') then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return actor;
end;
$$;
revoke all on function public.crm_require_admin() from public,anon,authenticated;

create function public.crm_list(p_search text default '', p_view text default 'open',
  p_stage text default 'all', p_page integer default 0, p_org uuid default null, p_member uuid default null)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog,public as $$
declare actor uuid := public.crm_require_admin();
  q text := lower(btrim(left(coalesce(p_search,''),160)));
  result jsonb;
begin
  with filtered as (
    select r.*, o.name as organization_name, nullif(o.claim_status,'unclaimed') as claim_status
    from public.crm_relationships r
    left join public.organizations o on o.id = r.organization_id
    where (p_org is null or r.organization_id = p_org)
      and (p_member is null or r.member_id = p_member)
      and (p_stage = 'all' or r.stage = p_stage)
      and (case p_view
        when 'all' then true
        when 'mine' then r.owner_id = actor and r.stage <> 'closed'
        when 'due' then r.follow_up_on <= (now() at time zone 'UTC')::date and r.stage <> 'closed'
        else r.stage <> 'closed' end)
      and (q = '' or strpos(lower(concat_ws(' ',r.name,o.name,r.next_step)),q) > 0
        or exists (select 1 from public.crm_contacts c where c.relationship_id = r.id
          and strpos(lower(concat_ws(' ',c.name,c.email,c.role)),q) > 0))
  ), page as (
    select * from filtered order by follow_up_on nulls last,updated_at desc,id
    limit 25 offset greatest(0,least(p_page,10000)) * 25
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by follow_up_on nulls last,updated_at desc,id) from page),'[]'),
    'total',(select count(*) from filtered),
    'counts',(select jsonb_build_object(
      'open',count(*) filter (where stage <> 'closed'),
      'mine',count(*) filter (where stage <> 'closed' and owner_id = actor),
      'due',count(*) filter (where stage <> 'closed' and follow_up_on <= (now() at time zone 'UTC')::date),
      'all',count(*)
    ) from public.crm_relationships
    where (p_org is null or organization_id = p_org) and (p_member is null or member_id = p_member))
  ) into result;
  return result;
end;
$$;

create function public.crm_detail(p_id uuid default null, p_ticket uuid default null, p_ticket_page integer default 0, p_activity_page integer default 0)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog,public as $$
declare result jsonb;
begin
  perform public.crm_require_admin();
  select to_jsonb(r) || jsonb_build_object(
    'organization_name',o.name,
    'claim_status',nullif(o.claim_status,'unclaimed'),
    'contacts',coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'subscriber_id',s.id,'subscription_status',case when exists (
        select 1 from public.email_suppressions es where es.email = c.email
      ) then 'suppressed' else s.status end) order by c.name,c.id)
      from public.crm_contacts c
      left join lateral (select sub.id,sub.status from public.email_subscribers sub
        where sub.email = c.email order by sub.updated_at desc,sub.id limit 1) s on true
      where c.relationship_id = r.id),'[]'),
    'affiliate_partners',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.partner_name,'enabled',a.enabled) order by a.partner_name,a.id)
      from public.affiliate_partners a where a.organization_id = r.organization_id),'[]'),
    'affiliate_merchants',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'enabled',m.is_enabled) order by m.display_name,m.id)
      from public.marketplace_merchants m where m.organization_id = r.organization_id),'[]'),
    'tickets',coalesce((select jsonb_agg(to_jsonb(tickets) order by received_at desc,id) from (
      select t.id,t.number,t.status,t.queue,t.received_at
      from public.crm_ticket_links l join public.contact_center_tickets t on t.id = l.ticket_id
      where l.relationship_id = r.id
      order by t.received_at desc,t.id limit 25 offset greatest(0,least(p_ticket_page,10000)) * 25
    ) tickets),'[]'),
    'ticket_count',(select count(*) from public.crm_ticket_links where relationship_id = r.id),
    'activity_count',(select count(*) from public.crm_activity where relationship_id = r.id),
    'activity',coalesce((select jsonb_agg(to_jsonb(activity) order by created_at desc,id) from (
      select a.id,a.actor_id,a.kind,a.body,a.created_at
      from public.crm_activity a where a.relationship_id = r.id
      order by a.created_at desc,a.id limit 25 offset greatest(0,least(p_activity_page,10000)) * 25
    ) activity),'[]')
  ) into result
  from public.crm_relationships r left join public.organizations o on o.id = r.organization_id
  where r.id = coalesce(p_id,(select relationship_id from public.crm_ticket_links where ticket_id = p_ticket));
  return result;
end;
$$;

create function public.crm_organizations(p_query text default '', p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog,public as $$
declare q text := lower(btrim(left(coalesce(p_query,''),120))); result jsonb;
begin
  perform public.crm_require_admin();
  select coalesce(jsonb_agg(to_jsonb(hits) order by exact desc,name,id),'[]') into result
  from (
    select o.id,o.name,o.slug,r.id as relationship_id,lower(o.name) = q as exact
    from public.organizations o left join public.crm_relationships r on r.organization_id = o.id
    where o.id = p_id or (p_id is null and length(q) >= 2 and o.duplicate_of_id is null
      and (strpos(lower(o.name),q) > 0 or strpos(lower(o.slug),q) > 0))
    order by exact desc,o.name,o.id limit 15
  ) hits;
  return result;
end;
$$;

create function public.crm_ticket_link(p_id uuid, p_ticket uuid, p_remove boolean default false)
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
    insert into public.crm_activity(relationship_id,actor_id,kind)
    values (p_id,actor,case when p_remove then 'ticket_unlinked' else 'ticket_linked' end);
  end if;
end;
$$;

create function public.crm_save(p_values jsonb, p_id uuid default null, p_version integer default null,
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
    insert into public.crm_activity(relationship_id,actor_id,kind) values (saved_id,actor,'created');
    if p_ticket is not null then perform public.crm_ticket_link(saved_id,p_ticket); end if;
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
        case when label is distinct from previous.name then 'Name changed' end,
        case when next_stage is distinct from previous.stage then 'Stage: ' || next_stage end,
        case when owner is distinct from previous.owner_id then 'Owner changed' end,
        case when due is distinct from previous.follow_up_on then 'Follow-up: ' || coalesce(due::text,'cleared') end,
        case when step is distinct from previous.next_step then 'Next step changed' end));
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

create function public.crm_contact_save(p_relationship uuid,p_values jsonb,p_contact uuid default null,
  p_version integer default null,p_remove boolean default false)
returns void language plpgsql security definer set search_path = pg_catalog,public as $$
declare actor uuid := public.crm_require_admin();
  label text := btrim(p_values->>'name');
  address text := nullif(lower(btrim(p_values->>'email')),'');
  job text := nullif(btrim(p_values->>'role'),'');
  action text;
begin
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
  insert into public.crm_activity(relationship_id,actor_id,kind) values (p_relationship,actor,action);
exception when unique_violation then
  raise exception 'Email already belongs to a contact on this relationship';
end;
$$;

create function public.crm_note(p_id uuid,p_body text)
returns void language plpgsql security definer set search_path = pg_catalog,public as $$
declare actor uuid := public.crm_require_admin();
begin
  if coalesce(btrim(p_body),'') = '' then raise exception 'Enter a note'; end if;
  insert into public.crm_activity(relationship_id,actor_id,kind,body) values (p_id,actor,'note',btrim(p_body));
end;
$$;

revoke all on function public.crm_list(text,text,text,integer,uuid,uuid), public.crm_detail(uuid,uuid,integer,integer),
  public.crm_organizations(text,uuid), public.crm_ticket_link(uuid,uuid,boolean), public.crm_save(jsonb,uuid,integer,uuid),
  public.crm_contact_save(uuid,jsonb,uuid,integer,boolean), public.crm_note(uuid,text) from public,anon,authenticated;
grant execute on function public.crm_list(text,text,text,integer,uuid,uuid), public.crm_detail(uuid,uuid,integer,integer),
  public.crm_organizations(text,uuid), public.crm_ticket_link(uuid,uuid,boolean), public.crm_save(jsonb,uuid,integer,uuid),
  public.crm_contact_save(uuid,jsonb,uuid,integer,boolean), public.crm_note(uuid,text) to authenticated;

create function public.crm_member(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog,public as $$
declare result jsonb;
begin
  perform public.crm_require_admin();
  select jsonb_build_object('id',u.id,'name',coalesce(nullif(p.display_name,''),nullif(p.username,''),'Member'),
    'relationship_id',r.id) into result
  from auth.users u left join public.profiles p on p.user_id = u.id
  left join public.crm_relationships r on r.member_id = u.id
  where u.id = p_id;
  return result;
end;
$$;

create function public.crm_businesses(p_query text default '',p_page integer default 0)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog,public as $$
declare q text := lower(btrim(left(coalesce(p_query,''),160))); result jsonb;
begin
  perform public.crm_require_admin();
  with eligible as (
    select o.id,o.name,o.slug,o.roles,o.claim_status,r.id as relationship_id,r.stage
    from public.organizations o left join public.crm_relationships r on r.organization_id = o.id
    where o.duplicate_of_id is null
      and (q = '' or strpos(lower(o.name),q) > 0 or strpos(lower(o.slug),q) > 0)
  ), page as (
    select * from eligible order by lower(name),id
    limit 25 offset greatest(0,least(p_page,10000)) * 25
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by lower(name),id) from page),'[]'),
    'total',(select count(*) from eligible)) into result;
  return result;
end;
$$;
revoke all on function public.crm_member(uuid),public.crm_businesses(text,integer) from public,anon,authenticated;
grant execute on function public.crm_member(uuid),public.crm_businesses(text,integer) to authenticated;

create function public.crm_ticket_relationship(p_ticket uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog,public as $$
declare result jsonb;
begin
  perform public.crm_require_admin();
  select jsonb_build_object('id',r.id,'name',r.name) into result
  from public.crm_ticket_links l join public.crm_relationships r on r.id = l.relationship_id
  where l.ticket_id = p_ticket;
  return result;
end;
$$;
revoke all on function public.crm_ticket_relationship(uuid) from public,anon,authenticated;
grant execute on function public.crm_ticket_relationship(uuid) to authenticated;

create function public.crm_members(p_query text default '',p_page integer default 0)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog,public as $$
declare q text := lower(btrim(left(coalesce(p_query,''),160))); result jsonb;
begin
  perform public.crm_require_admin();
  with eligible as (
    select u.id,coalesce(nullif(p.display_name,''),nullif(p.username,''),'Member') as name,
      u.email, p.user_id is not null as has_profile,r.id as relationship_id,r.stage
    from auth.users u left join public.profiles p on p.user_id = u.id
    left join public.crm_relationships r on r.member_id = u.id
    where q = '' or strpos(lower(concat_ws(' ',p.display_name,p.username,u.email)),q) > 0
  ), page as (
    select * from eligible order by lower(name),id
    limit 25 offset greatest(0,least(p_page,10000)) * 25
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by lower(name),id) from page),'[]'),
    'total',(select count(*) from eligible)) into result;
  return result;
end;
$$;
revoke all on function public.crm_members(text,integer) from public,anon,authenticated;
grant execute on function public.crm_members(text,integer) to authenticated;
