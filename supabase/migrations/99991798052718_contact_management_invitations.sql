-- Show the latest invitation per listing, including outreach predating a ticket link.
create function public.contact_center_invitations(p_ticket uuid)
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
      origin,sent_at,responded_at,expires_at
    from public.listing_claim_invitations where email=recipient
    order by entity_type,entity_id,sent_at desc
  ), candidates as (
    select doc_id from public.contact_center_content_links where ticket_id=p_ticket
    union
    select rtrim(entity_type,'s') || ':' || entity_id::text from recent
  ), listings as (
    select d.doc_id,d.title,d.entity_id,d.city,
      case d.entity_type when 'venue' then 'venues' when 'organization' then 'organizations'
        when 'hotel' then 'hotels' end as kind
    from candidates x join public.search_documents d on d.doc_id=x.doc_id
    where d.entity_type in ('venue','organization','hotel')
      and not coalesce(d.safety_gated,false) and d.liveness_status in ('live','unknown')
      and nullif(d.slug,'') is not null
  ), items as (
    select d.doc_id,d.title,d.city,d.kind,recipient as email,
      i.sent_at,i.responded_at,i.expires_at,i.origin,
      case when i.status='sent' and i.expires_at<=now() then 'expired' else i.status end as status,
      o.status as delivery,o.delivered_at,c.status as claim,
      case when i.id is null and recipient<>'' and l.doc_id is not null
        then coalesce(public.listing_claim_outreach_eligible(d.kind,d.entity_id)=recipient,false)
        else false end as can_send
    from listings d
    left join public.contact_center_content_links l on l.ticket_id=p_ticket and l.doc_id=d.doc_id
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

create function public.contact_center_invite(p_ticket uuid, p_doc text, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare item jsonb; batch jsonb; listing uuid;
begin
  if not exists (select 1 from public.user_roles where user_id=auth.uid() and role='admin')
    then raise exception 'admin_required' using errcode='42501'; end if;
  perform 1 from public.contact_center_tickets where id=p_ticket for update;
  select d.entity_id into listing from public.contact_center_content_links l
    join public.search_documents d on d.doc_id=l.doc_id
    where l.ticket_id=p_ticket and l.doc_id=p_doc for update of l;
  select value into item from jsonb_array_elements(public.contact_center_invitations(p_ticket))
    where value->>'doc_id'=p_doc and value->>'email'=p_email and (value->>'can_send')::boolean;
  if item is null or listing is null then raise exception 'Listing or recipient changed. Refresh the ticket.'; end if;
  batch := public.send_listing_claim_invitations(
    jsonb_build_array(jsonb_build_object('type',item->>'kind','id',listing)), 'admin');
  -- Roll back the enqueue if eligibility or the destination changed during confirmation.
  if not exists (select 1 from public.listing_claim_invitations
    where batch_id=(batch->>'batch_id')::uuid and email=p_email and entity_id=listing)
    then raise exception 'Invitation not queued. Check eligibility and outreach limits.'; end if;
  insert into public.contact_center_events(ticket_id,actor_id,kind,body)
    values(p_ticket,auth.uid(),'note','Management invitation queued for ' || (item->>'title'));
end $$;

revoke all on function public.contact_center_invitations(uuid), public.contact_center_invite(uuid,text,text) from public,anon;
grant execute on function public.contact_center_invitations(uuid), public.contact_center_invite(uuid,text,text) to authenticated;
