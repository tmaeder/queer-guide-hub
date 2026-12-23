-- Keep each delivery and its batch for audit and outreach limits. Only one
-- outreach link per listing can be current, including during concurrent sends.
alter table public.listing_claim_invitations add column replaced_at timestamptz;
create unique index listing_claim_invitations_current_outreach
  on public.listing_claim_invitations(entity_type,entity_id)
  where origin='outreach' and replaced_at is null;
drop index public.listing_claim_invitations_one_outreach;

-- Recheck current listing and recipient without treating prior outreach itself as a refusal.
create function api_private.contact_invitation_resend_allowed(i public.listing_claim_invitations)
returns boolean language sql stable set search_path = '' as $$
  select i.status='sent' and i.replaced_at is null and i.claim_id is null
    and i.responded_at is null
    and not exists (select 1 from public.listing_owner_claims c
      where c.entity_type=i.entity_type and c.entity_id=i.entity_id and
       (c.status in ('verified','pending') or
        (i.origin='self_service' and c.user_id=i.requested_by and c.status in ('rejected','revoked'))))
    and not exists (select 1 from public.listing_claim_invitations x
      where x.email=i.email and x.status in ('declined','bounced'))
    and not exists (select 1 from public.email_suppressions s where s.email=i.email)
    and not exists (select 1 from public.email_erased_mailboxes m
      where m.mailbox_hash=encode(sha256(convert_to(i.email,'UTF8')),'hex'))
    and (i.origin='outreach' or exists (select 1 from auth.users u
      where u.id=i.requested_by and u.email_confirmed_at is not null))
    and case i.entity_type
      when 'venues' then exists (select 1 from public.venues v
        where v.id=i.entity_id and lower(btrim(v.email))=i.email and not coalesce(v.safety_gated,false)
          and v.duplicate_of_id is null and v.closed_at is null and v.review_status is distinct from 'archived')
      when 'organizations' then exists (select 1 from public.organizations o
        where o.id=i.entity_id and lower(btrim(o.email))=i.email and not coalesce(o.safety_gated,false)
          and o.duplicate_of_id is null and o.status='active'
          and not (o.roles='{venue}'::text[] and o.primary_venue_id is not null))
      when 'hotels' then exists (select 1 from public.hotels h
        where h.id=i.entity_id and lower(btrim(h.email))=i.email and not coalesce(h.safety_gated,false)
          and h.duplicate_of_id is null and h.archived_at is null
          and h.hotel_type is distinct from 'bnb' and h.hotel_type is distinct from 'apartment'
          and not exists (select 1 from public.location_closure_statuses cs
            where cs.slug=h.closure_status and cs.counts_as_closed))
      else false end;
$$;
revoke all on function api_private.contact_invitation_resend_allowed(public.listing_claim_invitations)
  from public, anon, authenticated;

-- Show the latest invitation per listing, including outreach predating a ticket link.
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
        when 'hotel' then 'hotels' end as kind
    from candidates x join public.search_documents d on d.doc_id=x.doc_id
    where d.entity_type in ('venue','organization','hotel')
      and not coalesce(d.safety_gated,false) and d.liveness_status in ('live','unknown')
      and nullif(d.slug,'') is not null
  ), items as (
    select d.doc_id,d.title,d.city,d.kind,recipient as email,
      i.sent_at,i.responded_at,i.expires_at,i.origin,i.id as invitation_id,
      case when i.status='sent' and (o.status is null or o.status in ('accepted','delivered','failed'))
        then api_private.contact_invitation_resend_allowed(i.invitation)
        else false end as can_resend,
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

create function public.contact_center_resend_invitation(p_ticket uuid, p_invitation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  prior public.listing_claim_invitations;
  item jsonb; limits jsonb; batch uuid; replacement uuid;
  token text; link text; lifetime interval; duration text; instructions text;
  outreach boolean; mail public.email_outbox;
begin
  if not exists (select 1 from public.user_roles where user_id=auth.uid() and role='admin')
    then raise exception 'admin_required' using errcode='42501'; end if;
  perform 1 from public.contact_center_tickets where id=p_ticket for update;
  select * into prior from public.listing_claim_invitations
    where id=p_invitation and status='sent' and replaced_at is null for update;
  if not found then raise exception 'Invitation changed. Refresh the ticket.'; end if;

  outreach := prior.origin='outreach';
  if outreach then
    perform pg_advisory_xact_lock(hashtextextended('claim-outreach-send',0));
  else
    perform pg_advisory_xact_lock(hashtextextended('claim-code-user:' || prior.requested_by::text,0));
    perform pg_advisory_xact_lock(hashtextextended('claim-code-email:' || prior.email,0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(prior.entity_type || ':' || prior.entity_id::text,0));

  -- Same latest-invitation and ticket address checks as the panel, under lock.
  select value into item from jsonb_array_elements(public.contact_center_invitations(p_ticket))
    where value->>'invitation_id'=prior.id::text and (value->>'can_resend')::boolean;
  if item is null then raise exception 'Invitation is no longer eligible. Refresh the ticket.'; end if;
  if outreach then
    limits:=public.listing_claim_outreach_state();
    if (limits->>'paused')::boolean or (limits->>'remaining')::int<1 then
      raise exception 'Outreach paused or daily limit reached.';
    end if;
    insert into public.listing_claim_invitation_batches(created_by,origin,requested_count,sent_count)
      values(auth.uid(),'admin',1,1) returning id into batch;
    lifetime:=interval '30 days';
    duration:='30 days';
    instructions:='Sign in or create a Queer Guide account to manage this listing.';
  else
    if exists (
      select 1 from public.listing_claim_invitations x
      where x.origin='self_service' and x.created_at>now()-interval '24 hours'
      having count(*) filter(where x.requested_by=prior.requested_by)>=3
        or count(*) filter(where x.email=prior.email)>=3
        or count(*) filter(where x.entity_type=prior.entity_type and x.entity_id=prior.entity_id)>=3
    ) then raise exception 'Daily link limit reached. Try again tomorrow.'; end if;
    lifetime:=interval '24 hours';
    duration:='24 hours';
    instructions:='Sign in with the same account that requested access.';
  end if;

  token:=encode(extensions.gen_random_bytes(32),'hex');
  link:='https://queer.guide/claim/' || token;
  update public.listing_claim_invitations set replaced_at=now(),expires_at=least(expires_at,now())
    where id=prior.id;
  insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,requested_by,batch_id,expires_at)
    values(prior.entity_type,prior.entity_id,prior.email,prior.origin,encode(sha256(convert_to(token,'UTF8')),'hex'),
      case when outreach then auth.uid() else prior.requested_by end,batch,now()+lifetime)
    returning id into replacement;
  instructions:='Use this new link within ' || duration || '. It replaces your previous link. ' || instructions;
  mail:=public.email_enqueue(
    (case when outreach then 'listing-claim-outreach:' else 'listing-claim-code:' end)||replacement::text,prior.email,
    jsonb_build_object('category','transactional','from','The Queer Guide <noreply@queer.guide>','to',prior.email,
      'subject',left('New management link for '||regexp_replace(item->>'title','[[:cntrl:]]+',' ','g'),120),
      'html','<p>' || instructions || '</p>' ||
        public.listing_claim_email_card(item->>'title',item->>'city',
          'https://queer.guide/'||prior.entity_type||'/'||(public.listing_owner_snapshot(prior.entity_type,prior.entity_id)->>'slug')) ||
        '<p>If you did not request access, choose “This wasn’t me” on the invitation page.</p>',
      'text',instructions || E'\n' || link || E'\nIf you did not request access, choose “This wasn’t me” on the invitation page.',
      'headers','{}'::jsonb,'wrap',jsonb_build_object('heading','Your new management link',
        'message_class',case when outreach then 'contribution' else 'account' end,
        'action',jsonb_build_object('label','Manage listing','url',link),
        'reason','This address is listed as the contact for this place.')),
    case when outreach then 'listing_claim_outreach' else 'listing_claim_code' end,
    now()+least(lifetime,interval '7 days'),null);
  if mail.status is distinct from 'queued' then raise exception 'Could not queue replacement invitation.'; end if;
  insert into public.contact_center_events(ticket_id,actor_id,kind,body)
    values(p_ticket,auth.uid(),'note','Replacement management invitation queued for ' || (item->>'title'));
end $$;
revoke all on function public.contact_center_resend_invitation(uuid,uuid) from public,anon;
grant execute on function public.contact_center_resend_invitation(uuid,uuid) to authenticated;
