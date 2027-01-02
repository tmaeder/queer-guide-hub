-- Keep delivery, suppression and daily limits in the existing outreach pipeline.
-- An invitation stays private even if the original ticket is later removed.
alter table public.listing_claim_invitations add column private_ticket_id uuid;
create unique index listing_claim_current_private on public.listing_claim_invitations(entity_type,entity_id,email)
  where origin='outreach' and private_ticket_id is not null and replaced_at is null;
create unique index listing_claim_current_public on public.listing_claim_invitations(entity_type,entity_id)
  where origin='outreach' and private_ticket_id is null and replaced_at is null;
drop index public.listing_claim_invitations_current_outreach;

create function api_private.contact_invite_target(p_ticket uuid, p_kind text, p_id uuid, p_email text)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.contact_center_tickets t
    join public.contact_center_content_links l on l.ticket_id=t.id
    join public.search_documents d on d.doc_id=l.doc_id
    left join public.email_ingestions e on t.source_type='email' and e.id=t.source_id
    left join public.contact_submissions c on t.source_type='contact' and c.id=t.source_id
    left join public.community_submissions s on t.source_type='report' and s.id=t.source_id
    where t.id=p_ticket and t.status<>'spam' and d.entity_id=p_id and d.entity_type||'s'=p_kind
      and not coalesce(d.safety_gated,false) and d.liveness_status in ('live','unknown')
      and nullif(d.slug,'') is not null
      and lower(btrim(coalesce(e.from_address,c.email,s.data->>'contact_email')))=p_email
  ) and case p_kind
      when 'venues' then exists (select 1 from public.venues v
        where v.id=p_id and not coalesce(v.safety_gated,false)
          and v.duplicate_of_id is null and v.closed_at is null and v.review_status is distinct from 'archived')
      when 'organizations' then exists (select 1 from public.organizations o
        where o.id=p_id and not coalesce(o.safety_gated,false)
          and o.duplicate_of_id is null and o.status='active'
          and not (o.roles='{venue}'::text[] and o.primary_venue_id is not null))
      when 'hotels' then exists (select 1 from public.hotels h
        where h.id=p_id and not coalesce(h.safety_gated,false)
          and h.duplicate_of_id is null and h.archived_at is null
          and h.hotel_type is distinct from 'bnb' and h.hotel_type is distinct from 'apartment'
          and not exists (select 1 from public.location_closure_statuses cs
            where cs.slug=h.closure_status and cs.counts_as_closed))
      else false end;
$$;
revoke all on function api_private.contact_invite_target(uuid,text,uuid,text) from public,anon,authenticated;

create function api_private.contact_invite_allowed(p_ticket uuid,p_kind text,p_id uuid,p_email text)
returns boolean language sql stable set search_path='' as $$
  select length(p_email)<=254 and public.listing_claim_mask_email(p_email) is not null
    and p_email !~ '[[:cntrl:]]'
    and api_private.contact_invite_target(p_ticket,p_kind,p_id,p_email)
    and not exists(select from public.listing_owner_claims where entity_type=p_kind and entity_id=p_id
      and status in ('verified','pending'))
    and not exists(select from public.listing_claim_invitations where email=p_email and status in ('declined','bounced'))
    and not exists(select from public.email_suppressions where email=p_email)
    and not exists(select from public.email_erased_mailboxes where mailbox_hash=encode(sha256(convert_to(p_email,'UTF8')),'hex'))
    and (select count(*) from public.listing_claim_invitations where email=p_email
      and created_at>now()-interval '24 hours')<3;
$$;
revoke all on function api_private.contact_invite_allowed(uuid,text,uuid,text) from public,anon,authenticated;

create or replace function public.contact_center_invitations(p_ticket uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare recipient text; ticket_status text; result jsonb;
begin
  if not exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin')
    then raise exception 'admin_required' using errcode = '42501'; end if;

  -- For ownership, use the sender even when ordinary replies go to Reply-To.
  select lower(btrim(coalesce(e.from_address, c.email,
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
      private_ticket_id,origin,sent_at,responded_at,expires_at,inv as invitation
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
        then i.private_ticket_id is null and api_private.contact_invitation_resend_allowed(i.invitation)
        else false end as can_resend,
      case when i.status='sent' and i.expires_at<=now() then 'expired' else i.status end as status,
      i.private_ticket_id is not null as private_invitation,
      case when d.kind in ('venues','organizations','hotels') and l.doc_id is not null
        and owner.id is null and (
          (i.id is null and not coalesce(public.listing_claim_outreach_eligible(d.kind,d.entity_id)=recipient,false))
          or (i.private_ticket_id=p_ticket and i.status='sent' and i.claim_id is null
              and o.status in ('accepted','delivered','failed')))
        then api_private.contact_invite_allowed(p_ticket,d.kind,d.entity_id,recipient)
        else false end as can_invite_sender,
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

-- The supplied email is a confirmation check, never a free-form destination.
create function public.contact_center_invite_sender(p_ticket uuid,p_doc text,p_email text,p_replace uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  item jsonb; limits jsonb; kind text; listing uuid; recipient text;
  batch uuid; invitation uuid; token text; link text; instructions text;
begin
  if not exists(select from public.user_roles where user_id=auth.uid() and role='admin')
    then raise exception 'admin_required' using errcode='42501'; end if;
  perform 1 from public.contact_center_tickets where id=p_ticket for update;
  select d.entity_id,d.entity_type||'s' into listing,kind from public.contact_center_content_links l
    join public.search_documents d on d.doc_id=l.doc_id
    where l.ticket_id=p_ticket and l.doc_id=p_doc for update of l;
  if not found then raise exception 'Link the listing to this ticket first.'; end if;
  if p_replace is not null then
    perform 1 from public.listing_claim_invitations where id=p_replace and private_ticket_id=p_ticket for update;
    if not found then raise exception 'Invitation changed. Refresh the ticket.'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('claim-outreach-send',0));
  perform pg_advisory_xact_lock(hashtextextended(kind||':'||listing::text,0));
  select value into item from jsonb_array_elements(public.contact_center_invitations(p_ticket))
    where value->>'doc_id'=p_doc and value->>'email'=p_email and (value->>'can_invite_sender')::boolean
      and (value->>'invitation_id')::uuid is not distinct from p_replace;
  if item is null then raise exception 'Listing or sender changed. Refresh the ticket.'; end if;
  recipient:=item->>'email';
  limits:=public.listing_claim_outreach_state();
  if (limits->>'paused')::boolean or (limits->>'remaining')::int<1 then
    raise exception 'Outreach paused or daily limit reached.';
  end if;
  if p_replace is not null then
    update public.listing_claim_invitations set replaced_at=now(),expires_at=least(expires_at,now())
      where id=p_replace and private_ticket_id=p_ticket and replaced_at is null;
    if not found then raise exception 'Invitation changed. Refresh the ticket.'; end if;
  end if;
  insert into public.listing_claim_invitation_batches(created_by,origin,requested_count,sent_count)
    values(auth.uid(),'admin',1,1) returning id into batch;
  token:=encode(extensions.gen_random_bytes(32),'hex');
  link:='https://queer.guide/claim/'||token;
  insert into public.listing_claim_invitations(entity_type,entity_id,email,origin,token_hash,requested_by,batch_id,expires_at,private_ticket_id)
    values(kind,listing,recipient,'outreach',encode(sha256(convert_to(token,'UTF8')),'hex'),
      auth.uid(),batch,now()+interval '30 days',p_ticket) returning id into invitation;
  instructions:='Use this private link within 30 days. Sign in or create an account with the email address that received this invitation. Confirm your email, then select “Take over this listing”. We may review your request. Your email will not be added to the public listing.';
  perform public.email_enqueue('listing-claim-outreach:'||invitation::text,recipient,
    jsonb_build_object('category','transactional','from','The Queer Guide <noreply@queer.guide>','to',recipient,
      'subject',left('Manage your Queer Guide listing: '||regexp_replace(item->>'title','[[:cntrl:]]+',' ','g'),120),
      'html',public.listing_claim_email_card(item->>'title',item->>'city',
        'https://queer.guide/'||kind||'/'||(public.listing_owner_snapshot(kind,listing)->>'slug'))||
        '<p>'||instructions||'</p>',
      'text',instructions||E'\n'||link,'headers','{}'::jsonb,
      'wrap',jsonb_build_object('heading','Your private management invitation','message_class','contribution',
        'action',jsonb_build_object('label','Manage listing','url',link),
        'reason','Queer Guide sent this invitation in response to a message from this address.')),
    'listing_claim_outreach',now()+interval '7 days',null);
  if not exists(select from public.email_outbox where idempotency_key='listing-claim-outreach:'||invitation::text
    and status='queued') then raise exception 'Could not queue invitation.'; end if;
  insert into public.contact_center_events(ticket_id,actor_id,kind,body)
    values(p_ticket,auth.uid(),'note','Private management invitation queued for '||(item->>'title'));
end $$;
revoke all on function public.contact_center_invite_sender(uuid,text,text,uuid) from public,anon;
grant execute on function public.contact_center_invite_sender(uuid,text,text,uuid) to authenticated;

create or replace function public.get_listing_claim_invitation(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.listing_claim_invitations; v_listing jsonb;
begin
  select * into v from public.listing_claim_invitations
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  begin
    v_listing := public.listing_owner_snapshot(v.entity_type, v.entity_id);
  exception when no_data_found then
    return jsonb_build_object('status', 'invalid');
  end;
  return jsonb_build_object(
    'status', case when v.status = 'sent' and v.expires_at <= now() then 'expired' else v.status end,
    'origin', v.origin, 'private_invitation', v.private_ticket_id is not null,
    'entity_type', v.entity_type,
    'listing_name', v_listing->>'name',
    'listing_slug', v_listing->>'slug',
    'masked_email', public.listing_claim_mask_email(v.email),
    'requires_requester', v.origin = 'self_service');
end;
$$;
create or replace function public.decline_listing_claim_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.listing_claim_invitations; v_disputed jsonb;
begin
  select * into v from public.listing_claim_invitations
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if v.status = 'sent' and v.replaced_at is null then
    update public.listing_claim_invitations set status = 'declined', responded_at = now() where id = v.id;
    if v.origin = 'outreach' and v.private_ticket_id is null then
      v_disputed := jsonb_build_object('listing_email_disputed', jsonb_build_object('at', now(), 'invitation_id', v.id));
      if v.entity_type = 'venues' then
        update public.venues set needs_attention = true, enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || v_disputed
          where id = v.entity_id;
      elsif v.entity_type = 'organizations' then
        update public.organizations set needs_attention = true, enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || v_disputed
          where id = v.entity_id;
      elsif v.entity_type = 'hotels' then
        update public.hotels set enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || v_disputed
          where id = v.entity_id;
      end if;
    end if;
    return jsonb_build_object('status', 'declined');
  end if;
  return jsonb_build_object('status', v.status);
end;
$$;
create or replace function public.accept_listing_claim_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_email text; v public.listing_claim_invitations; v_listing jsonb;
  v_reason text; v_status text; v_host text; v_id uuid; v_old public.listing_owner_claims; v_note text;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select email into v_email from auth.users where id = v_uid and email_confirmed_at is not null;
  if v_email is null then raise exception 'Verify your account email before requesting ownership' using errcode = '42501'; end if;
  select * into v from public.listing_claim_invitations
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if not found or v.status <> 'sent' or v.expires_at <= now() then
    raise exception 'This link is no longer valid' using errcode = 'P0002';
  end if;
  if v.origin = 'self_service' and v.requested_by is distinct from v_uid then
    raise exception 'Open this link with the account that requested it' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(v.entity_type, v.entity_id);
  if v.private_ticket_id is not null then
    if lower(btrim(v_email)) is distinct from v.email or not exists (
      select from auth.users where id=v_uid and deleted_at is null and not coalesce(is_anonymous,false)
        and (banned_until is null or banned_until<=now())) then
      raise exception 'Sign in with the verified email that received this invitation' using errcode='42501';
    end if;
    if not api_private.contact_invite_target(v.private_ticket_id,v.entity_type,v.entity_id,v.email) then
      raise exception 'This invitation is no longer available' using errcode='P0002';
    end if;
  elsif lower(btrim(coalesce(v_listing->'values'->>'email', ''))) <> v.email then
    raise exception 'The listing''s email changed; request a new link' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v.entity_type || ':' || v.entity_id::text, 0));
  select * into v_old from public.listing_owner_claims
    where entity_type = v.entity_type and entity_id = v.entity_id and user_id = v_uid;
  if found and v_old.status = 'verified' then
    -- Already the owner: nothing to create.
    update public.listing_claim_invitations set status = 'claimed', claim_id = v_old.id, responded_at = now() where id = v.id;
    return jsonb_build_object('claim_id', v_old.id, 'status', 'verified');
  end if;
  if v.private_ticket_id is null then
    v_reason := public.listing_claim_listed_email_review_reason(v.entity_type, v.entity_id, v.email);
  elsif public.listing_claim_domain_matches(v.email,v_listing->'values'->>'website') then
    v_reason := public.listing_claim_domain_review_reason(v.entity_type,v.entity_id,v.email);
  else
    v_reason := 'Private contact address requires review';
  end if;
  if exists (select 1 from public.listing_owner_claims where entity_type = v.entity_type and entity_id = v.entity_id and status = 'verified') then
    v_reason := concat_ws('; ', v_reason, 'listing already has a verified owner');
  end if;
  v_status := case when v_reason is null then 'verified' else 'pending' end;
  if v_status = 'pending' and (not found or v_old.status = 'withdrawn')
     and (select count(*) from public.listing_owner_claims where user_id = v_uid and status = 'pending') >= 20 then
    raise exception 'Finish your pending claims before submitting more';
  end if;
  v_host := coalesce(public.listing_claim_website_host(v_listing->'values'->>'website'), 'queer.guide');
  v_note := case when v.private_ticket_id is not null then 'Confirmed the private invitation address.'
    else format('Confirmed control of the listed email %s through a queer.guide link.', v.email) end
    || coalesce(' Needs review: ' || v_reason || '.', '');

  insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
      evidence_url, evidence_notes, status, review_notes, reviewed_at)
  values (v.entity_type, v.entity_id, v_uid, v_email, v_listing->>'name', 'https://' || v_host, v_note,
      v_status,
      case when v_status = 'verified' then case when v.private_ticket_id is null
        then 'Verified automatically: confirmed the listed email, which uses the listing website''s domain.'
        else 'Verified the private invitation address on the listing website domain.' end end,
      case when v_status = 'verified' then now() end)
  on conflict (entity_type, entity_id, user_id) do update
    set status = excluded.status,
        -- a pending manual claim keeps its own evidence; the link confirmation is added to it
        evidence_url = case when listing_owner_claims.status = 'pending' then listing_owner_claims.evidence_url else excluded.evidence_url end,
        evidence_notes = case when listing_owner_claims.status = 'pending'
          then left(listing_owner_claims.evidence_notes || E'\n' || excluded.evidence_notes, 4000) else excluded.evidence_notes end,
        contact_email = excluded.contact_email, review_notes = excluded.review_notes,
        reviewed_by = null, reviewed_at = excluded.reviewed_at, updated_at = now()
    where listing_owner_claims.status in ('pending', 'withdrawn')
  returning id into v_id;
  if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;

  update public.listing_claim_invitations set status = 'claimed', claim_id = v_id, responded_at = now() where id = v.id;
  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
    values (v_id, v_uid, case when v.private_ticket_id is not null then case when v_status='verified' then 'verified_by_private_invitation' else 'requested_by_private_invitation' end when v_status = 'verified' then 'verified_by_listed_email' else 'requested_by_listed_email' end,
      jsonb_build_object('invitation_id', v.id, 'listed_email', case when v.private_ticket_id is null then v.email end, 'ticket_id', v.private_ticket_id, 'review_reason', v_reason,
        'previous_status', v_old.status, 'previous_evidence_url', v_old.evidence_url, 'previous_evidence_notes', v_old.evidence_notes));
  return jsonb_build_object('claim_id', v_id, 'status', v_status);
end;
$$;
