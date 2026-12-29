-- Include hotels in the public records staff can search and link.
create or replace function public.contact_center_content(p_query text default '',p_ticket uuid default null)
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
  and sd.entity_type in ('venue','hotel','event','city','country','organization','news','personality','marketplace','guide')
  and not coalesce(sd.safety_gated,false) and sd.liveness_status in ('live','unknown') and nullif(sd.slug,'') is not null
  order by ts_rank(sd.search_tsv,plainto_tsquery('simple',extensions.unaccent(q))) desc,sd.doc_id limit 12
 ) hits
 ), matches as (
 select sd.doc_id,sd.entity_type,sd.entity_id,sd.title,sd.slug,sd.city,sd.country,left(sd.description,1200) description,
 exists(select 1 from public.contact_center_content_links l where l.ticket_id=p_ticket and l.doc_id=sd.doc_id) linked
 from public.search_documents sd join candidates candidate on candidate.doc_id=sd.doc_id where sd.entity_type in ('venue','hotel','event','city','country','organization','news','personality','marketplace','guide')
 and not coalesce(sd.safety_gated,false) and sd.liveness_status in ('live','unknown') and nullif(sd.slug,'') is not null

 order by linked desc,(lower(sd.title)=lower(q)) desc,sd.quality_score desc nulls last,sd.doc_id limit 12)
 select coalesce(jsonb_agg(to_jsonb(matches)),'[]'::jsonb) into result from matches;
 return result;
end $$;
revoke all on function public.contact_center_content(text,uuid) from public,anon;
grant execute on function public.contact_center_content(text,uuid) to authenticated;

create or replace function public.contact_center_link(p_ticket uuid,p_doc text,p_remove boolean default false)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin') then raise exception 'admin_required' using errcode='42501'; end if;
 if p_remove then delete from public.contact_center_content_links where ticket_id=p_ticket and doc_id=p_doc;
 else
  if not exists(select 1 from public.search_documents where doc_id=p_doc and entity_type in ('venue','hotel','event','city','country','organization','news','personality','marketplace','guide') and not coalesce(safety_gated,false) and liveness_status in ('live','unknown') and nullif(slug,'') is not null) then raise exception 'Public content not available'; end if;
  insert into public.contact_center_content_links(ticket_id,doc_id,added_by) values(p_ticket,p_doc,(select auth.uid())) on conflict do nothing;
 end if;
end $$;
revoke all on function public.contact_center_link(uuid,text,boolean) from public,anon;
grant execute on function public.contact_center_link(uuid,text,boolean) to authenticated;

-- Show verified ownership independently of invitation history.
create or replace function public.contact_center_invitations(p_ticket uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare recipient text; ticket_status text; result jsonb;
begin
  if not exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin')
    then raise exception 'admin_required' using errcode = '42501'; end if;

  select lower(btrim(coalesce(e.ai_extraction->>'reply_to', e.from_address, c.email,
    s.data->>'contact_email', ''))), t.status
  into recipient, ticket_status
  from public.contact_center_tickets t
  left join public.email_ingestions e on t.source_type='email' and e.id=t.source_id
  left join public.contact_submissions c on t.source_type='contact' and c.id=t.source_id
  left join public.community_submissions s on t.source_type='report' and s.id=t.source_id
  where t.id=p_ticket;
  if not found or ticket_status='spam' then return '[]'::jsonb; end if;

  with recent as (
    select distinct on (entity_type,entity_id) entity_type,entity_id,id,status,claim_id,
      origin,sent_at,responded_at,expires_at,inv as invitation
    from public.listing_claim_invitations inv where email=recipient and replaced_at is null
    order by entity_type,entity_id,sent_at desc
  ), candidates as (
    select doc_id from public.contact_center_content_links where ticket_id=p_ticket
    union
    select rtrim(entity_type,'s') || ':' || entity_id::text from recent
  ), listings as (
    select d.doc_id,d.title,d.entity_id,d.city,
      case d.entity_type when 'venue' then 'venues' when 'organization' then 'organizations'
        when 'hotel' then 'hotels' when 'event' then 'events'
        when 'marketplace' then 'marketplace_listings' end as kind
    from candidates x join public.search_documents d on d.doc_id=x.doc_id
    where d.entity_type in ('venue','organization','hotel','event','marketplace')
      and not coalesce(d.safety_gated,false) and d.liveness_status in ('live','unknown')
      and nullif(d.slug,'') is not null
  ), items as (
    select d.doc_id,d.title,d.city,d.kind,recipient as email,
      l.doc_id is not null as linked, d.entity_id, owner.id is not null as managed,
      owner.contact_email as owner_email,
      i.sent_at,i.responded_at,i.expires_at,i.origin,i.id as invitation_id,
      case when i.status='sent' and (o.status is null or o.status in ('accepted','delivered','failed'))
        then api_private.contact_invitation_resend_allowed(i.invitation)
        else false end as can_resend,
      case when i.status='sent' and i.expires_at<=now() then 'expired' else i.status end as status,
      o.status as delivery,o.delivered_at,c.status as claim,
      case when d.kind in ('venues','organizations','hotels') and owner.id is null
        and i.id is null and recipient<>'' and l.doc_id is not null
        then coalesce(public.listing_claim_outreach_eligible(d.kind,d.entity_id)=recipient,false)
        else false end as can_send
    from listings d
    left join public.contact_center_content_links l on l.ticket_id=p_ticket and l.doc_id=d.doc_id
    left join public.listing_owner_claims owner on owner.entity_type=d.kind
      and owner.entity_id=d.entity_id and owner.status='verified'
    left join recent i on i.entity_type=d.kind and i.entity_id=d.entity_id
    left join public.listing_owner_claims c on c.id=i.claim_id
    left join public.email_outbox o on o.idempotency_key=
      (case i.origin when 'outreach' then 'listing-claim-outreach:' else 'listing-claim-code:' end)||i.id::text
    where l.doc_id is not null or i.id is not null
  )
  select coalesce(jsonb_agg(to_jsonb(items) order by sent_at desc,title),'[]'::jsonb)
    into result from items;
  return result;
end $$;

create or replace function public.contact_center_owner_account(p_email text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account jsonb;
begin
  if not exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')
    then raise exception 'admin_required' using errcode='42501'; end if;
  select jsonb_build_object('id',u.id,'email',u.email,'username',p.username) into account
    from auth.users u left join public.profiles p on p.user_id=u.id
    where lower(u.email)=lower(btrim(p_email)) and nullif(btrim(u.email),'') is not null
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now()) and not coalesce(u.is_anonymous,false);
  if account is null then raise exception 'No active account with this verified email.'; end if;
  if account->>'id'=auth.uid()::text then raise exception 'You cannot assign a listing to yourself.'; end if;
  return account;
end $$;

create or replace function public.contact_center_assign_listing(p_ticket uuid,p_doc text,p_entity uuid,p_user uuid,p_email text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); ticket_number bigint; item jsonb; listing jsonb; kind text;
  account jsonb; claim_id uuid; previous text; note text; title text;
begin
  if not exists(select 1 from public.user_roles where user_id=actor and role='admin')
    then raise exception 'admin_required' using errcode='42501'; end if;
  select number into ticket_number from public.contact_center_tickets
    where id=p_ticket and status<>'spam' for update;
  if not found then raise exception 'Ticket unavailable.'; end if;
  perform 1 from public.contact_center_content_links where ticket_id=p_ticket and doc_id=p_doc for update;
  if not found then raise exception 'Link this listing to the ticket first.'; end if;
  select value into item from jsonb_array_elements(public.contact_center_invitations(p_ticket))
    where value->>'doc_id'=p_doc and value->>'entity_id'=p_entity::text and (value->>'linked')::boolean;
  if item is null then raise exception 'Listing unavailable. Refresh the ticket.'; end if;
  kind:=item->>'kind';
  perform pg_advisory_xact_lock(hashtextextended(kind || ':' || p_entity::text,0));
  perform 1 from auth.users where id=p_user for share;
  account:=public.contact_center_owner_account(p_email);
  if (account->>'id')::uuid is distinct from p_user then raise exception 'Account changed. Check the email again.'; end if;
  listing:=public.listing_owner_snapshot(kind,p_entity);
  title:=listing->>'name';
  if exists(select 1 from public.listing_owner_claims c where c.entity_type=kind and c.entity_id=p_entity
     and (c.status='verified' or (c.status='pending' and c.user_id<>p_user))) then
    raise exception 'Existing owner or competing claim. Review ownership claims first.';
  end if;
  select c.id,c.status into claim_id,previous from public.listing_owner_claims c
    where c.entity_type=kind and c.entity_id=p_entity and c.user_id=p_user for update;
  note:=format('Management access approved via Contact Center ticket #%s.',ticket_number);
  if previous in ('rejected','revoked') then
    raise exception 'Previous claim rejected or revoked. Review ownership history first.';
  elsif previous='pending' then
    perform public.review_listing_ownership(claim_id,'verified',note);
  else
    insert into public.listing_owner_claims(entity_type,entity_id,user_id,contact_email,listing_name,
      evidence_url,evidence_notes,status,reviewed_by,reviewed_at,review_notes)
    values(kind,p_entity,p_user,lower(account->>'email'),title,
      'https://queer.guide/admin/postfach?ticket='||p_ticket::text,note,'verified',actor,now(),note)
    on conflict(entity_type,entity_id,user_id) do update set
      status='verified',contact_email=excluded.contact_email,listing_name=excluded.listing_name,
      evidence_url=excluded.evidence_url,evidence_notes=excluded.evidence_notes,
      reviewed_by=actor,reviewed_at=now(),review_notes=note,updated_at=now()
      where listing_owner_claims.status='withdrawn'
    returning id into claim_id;
    if claim_id is null then raise exception 'Claim changed. Refresh the ticket.'; end if;
    insert into public.listing_owner_audit(claim_id,actor_id,action,changes)
      values(claim_id,actor,'verified',jsonb_build_object('ticket_id',p_ticket,'previous_status',previous,'notes',note));
  end if;
  insert into public.contact_center_events(ticket_id,actor_id,kind,body)
    values(p_ticket,actor,'note',format('Assigned management of %s to %s.',title,account->>'email'));
  return claim_id;
end $$;
revoke all on function public.contact_center_owner_account(text),
  public.contact_center_assign_listing(uuid,text,uuid,uuid,text) from public,anon;
grant execute on function public.contact_center_owner_account(text),
  public.contact_center_assign_listing(uuid,text,uuid,uuid,text) to authenticated;
