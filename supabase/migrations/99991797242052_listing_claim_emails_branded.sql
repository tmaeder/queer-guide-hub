-- Listing-claim emails: branded shell and warmer copy.
--
-- These emails are built here in SQL and went out as bare HTML. The payload now
-- carries a `wrap` object (heading, message_class, reason, action); the email
-- sender (_shared/email-outbox.ts renderOutboxPayload) applies the shared branded
-- shell at send time, so the shell keeps one implementation. `html` holds the
-- body only.
--
-- Discreet-mode status emails are deliberately NOT wrapped: the shell prints
-- "The Queer Guide" and a queer.guide link, which is what discreet mode hides.

-- The listing box shown inside an email: name, place, link. Inputs are escaped here.
create or replace function public.listing_claim_email_card(p_name text, p_place text, p_url text)
returns text language sql immutable set search_path = '' as $$
  select '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#EDEDE6;border-radius:12px;margin:4px 0 16px;"><tr><td style="padding:14px 16px;">'
    || '<div style="font-size:17px;font-weight:700;color:#111111;">' || public.listing_claim_outreach_html(coalesce(p_name, '')) || '</div>'
    || coalesce('<div style="font-size:14px;color:#3d3d3a;">' || public.listing_claim_outreach_html(nullif(btrim(p_place), '')) || '</div>', '')
    || coalesce('<div style="font-size:13px;margin-top:4px;"><a href="' || public.listing_claim_outreach_html(p_url) || '" style="color:#111111;">'
      || public.listing_claim_outreach_html(regexp_replace(p_url, '^https://', '')) || '</a></div>', '')
    || '</td></tr></table>';
$$;

-- The city a listing is in, for the email card. NULL when unknown.
create or replace function public.listing_claim_email_city(p_type text, p_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_city text;
begin
  if p_type not in ('organizations','venues','hotels') then return null; end if;
  execute format('select ci.name from public.%I t join public.cities ci on ci.id = t.city_id where t.id = $1', p_type)
    into v_city using p_id;
  if v_city is null and p_type <> 'organizations' then
    execute format('select t.city from public.%I t where t.id = $1', p_type) into v_city using p_id;
  end if;
  return nullif(btrim(regexp_replace(v_city, '[[:cntrl:]]+', ' ', 'g')), '');
exception when others then
  return null;
end;
$$;
revoke all on function public.listing_claim_email_card(text, text, text), public.listing_claim_email_city(text, uuid)
  from public, anon, authenticated;

-- Outreach: body plus wrap. The send function copies `wrap` into the payload.
create or replace function public.listing_claim_outreach_email(p_type text, p_id uuid, p_link text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_listing jsonb; v_city text; v_plain text; v_url text; v_where text;
begin
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Unsupported listing type' using errcode = '22023'; end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  v_city := public.listing_claim_email_city(p_type, p_id);
  v_plain := btrim(regexp_replace(regexp_replace(v_listing->>'name', '[[:cntrl:]]+', ' ', 'g'),
    '[​-‏‪-‮⁦-⁩]', '', 'g'));
  v_url := 'https://queer.guide/' || p_type || '/' || (v_listing->>'slug');
  v_where := v_plain || coalesce(' in ' || v_city, '');
  return jsonb_build_object(
    'subject', left('Your listing on queer.guide: ' || v_plain, 120),
    'html', '<p style="margin:0 0 12px;">Hi! Your place is listed on queer.guide, where LGBTQ+ travellers and locals look for places to go.</p>'
      || public.listing_claim_email_card(v_plain, v_city, v_url)
      || '<p style="margin:0 0 12px;">If you run it, we would love for you to look after the listing. It is free and takes a minute: add photos, keep opening hours and contact details current, and tell visitors about accessibility. Accurate listings help people find you and feel welcome before they arrive.</p>'
      || '<p style="margin:16px 0 0;font-size:13px;color:#3d3d3a;">This is the only email we send about this listing unless someone asks to manage it. If it isn''t yours or the address is wrong, open the same link and choose “This isn''t mine”, and we''ll flag the listing for correction. queer.guide never asks for your password.</p>',
    'text', 'Hi! Your place is listed on queer.guide, where LGBTQ+ travellers and locals look for places to go.' || E'\n\n'
      || v_where || E'\n' || v_url || E'\n\n'
      || 'If you run it, we would love for you to look after the listing. It is free and takes a minute: add photos, keep opening hours and contact details current, and tell visitors about accessibility.' || E'\n\n'
      || 'Take over this listing: ' || p_link || E'\n\n'
      || 'This is the only email we send about this listing unless someone asks to manage it. If it isn''t yours or the address is wrong, open the same link and choose “This isn''t mine”, and we''ll flag the listing for correction. queer.guide never asks for your password.',
    'wrap', jsonb_build_object(
      'heading', 'Is this your place? Say hello',
      'message_class', 'contribution',
      'action', jsonb_build_object('label', 'Take over this listing', 'url', p_link),
      'reason', 'You get this email because this address is shown on the ' || v_plain || ' listing on queer.guide.'));
end;
$$;

create or replace function public.send_listing_claim_invitations(p_items jsonb, p_origin text default 'admin'::text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_caller text := public.listing_claim_outreach_caller(); v_state jsonb; v_remaining int; v_batch uuid;
  v_item jsonb; v_type text; v_id uuid; v_email text; v_token text; v_inv uuid; v_mail jsonb;
  v_sent int := 0; v_skipped int := 0; v_trimmed int := 0;
begin
  if p_origin is null or p_origin not in ('admin','auto') then
    raise exception 'Unsupported origin' using errcode = '22023'; end if;
  if (p_origin = 'admin' and v_caller is distinct from 'admin') or (p_origin = 'auto' and v_caller is distinct from 'service') then
    raise exception 'Admin required' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'Send a list of at most 50 listings' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('claim-outreach-send', 0));
  v_state := public.listing_claim_outreach_state();
  if (v_state->>'paused')::boolean then
    raise exception 'Outreach is paused: %', v_state->>'pause_reason' using errcode = 'P0001';
  end if;
  v_remaining := (v_state->>'remaining')::int;
  insert into public.listing_claim_invitation_batches(created_by, origin, requested_count)
    values (case when v_caller = 'admin' then auth.uid() end, p_origin, jsonb_array_length(p_items))
    returning id into v_batch;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if v_sent >= v_remaining then v_trimmed := v_trimmed + 1; continue; end if;
    v_type := v_item->>'type';
    v_id := case when v_item->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (v_item->>'id')::uuid end;
    if v_id is null or v_type is null or v_type not in ('organizations','venues','hotels') then
      v_skipped := v_skipped + 1; continue;
    end if;
    v_email := public.listing_claim_outreach_eligible(v_type, v_id);
    -- the listing leaves the candidate cache whether it is sent now or no longer eligible
    delete from public.listing_claim_outreach_pool_cache c where c.entity_type = v_type and c.entity_id = v_id;
    if v_email is null then v_skipped := v_skipped + 1; continue; end if;
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_mail := public.listing_claim_outreach_email(v_type, v_id, 'https://queer.guide/claim/' || v_token);
    begin
      insert into public.listing_claim_invitations(entity_type, entity_id, email, origin, token_hash, requested_by, batch_id, expires_at)
      values (v_type, v_id, v_email, 'outreach', encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
        case when v_caller = 'admin' then auth.uid() end, v_batch, now() + interval '30 days')
      returning id into v_inv;
    exception when unique_violation then
      -- the one-outreach-per-listing index is the last line of defence
      v_skipped := v_skipped + 1; continue;
    end;
    perform public.email_enqueue('listing-claim-outreach:' || v_inv::text, v_email,
      jsonb_build_object('category', 'transactional', 'from', 'The Queer Guide <noreply@queer.guide>', 'to', v_email,
        'subject', v_mail->>'subject', 'html', v_mail->>'html', 'text', v_mail->>'text', 'headers', '{}'::jsonb,
        'wrap', v_mail->'wrap'),
      'listing_claim_outreach', now() + interval '7 days', null);
    v_sent := v_sent + 1;
  end loop;

  update public.listing_claim_invitation_batches set sent_count = v_sent where id = v_batch;
  return jsonb_build_object('batch_id', v_batch, 'sent', v_sent, 'skipped', v_skipped + v_trimmed,
    'trimmed', v_trimmed, 'remaining', greatest(v_remaining - v_sent, 0));
end;
$$;

create or replace function public.request_listing_claim_code(p_type text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_listing jsonb; v_email text; v_token text; v_id uuid; v_link text;
  v_name text; v_plain text; v_gated boolean;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Email links are not available for this listing type' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = v_uid and email_confirmed_at is not null) then
    raise exception 'Verify your account email before requesting ownership' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  v_email := lower(btrim(coalesce(v_listing->'values'->>'email', '')));
  if public.listing_claim_mask_email(v_email) is null then
    raise exception 'This listing has no email address' using errcode = '22023';
  end if;
  execute format('select (to_jsonb(t)->>''safety_gated'')::boolean from public.%I t where id = $1', p_type) into v_gated using p_id;
  if coalesce(v_gated, false) then
    raise exception 'Email links are not available for this listing' using errcode = '22023';
  end if;
  -- Fixed lock order: user, address, listing.
  perform pg_advisory_xact_lock(hashtextextended('claim-code-user:' || v_uid::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('claim-code-email:' || v_email, 0));
  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_id::text, 0));
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified') then
    raise exception 'Listing already has a verified owner';
  end if;
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id
      and user_id = v_uid and status in ('rejected','revoked')) then
    raise exception 'This claim was declined or revoked; contact support';
  end if;
  if (select count(*) from public.listing_claim_invitations where requested_by = v_uid and origin = 'self_service'
      and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Too many links today. Try again tomorrow.';
  end if;
  if (select count(*) from public.listing_claim_invitations where entity_type = p_type and entity_id = p_id
      and origin = 'self_service' and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Too many links for this listing today. Try again tomorrow.';
  end if;
  if (select count(*) from public.listing_claim_invitations where email = v_email and origin = 'self_service'
      and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Too many links to this address today. Try again tomorrow.';
  end if;
  if exists (select 1 from public.listing_claim_invitations where email = v_email and status = 'declined'
      and responded_at > now() - interval '90 days') then
    raise exception 'This address asked us not to send these links';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.listing_claim_invitations(entity_type, entity_id, email, origin, token_hash, requested_by, expires_at)
  values (p_type, p_id, v_email, 'self_service', encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_uid, now() + interval '24 hours')
  returning id into v_id;

  v_link := 'https://queer.guide/claim/' || v_token;
  v_plain := regexp_replace(v_listing->>'name', '[[:cntrl:]]', ' ', 'g');
  perform public.email_enqueue(
    'listing-claim-code:' || v_id::text,
    v_email,
    jsonb_build_object('category', 'transactional', 'from', 'The Queer Guide <noreply@queer.guide>', 'to', v_email,
      'subject', 'Confirm you manage ' || v_plain || ' on queer.guide',
      'html', '<p style="margin:0 0 12px;">Great to have you! You asked to manage this listing on queer.guide. One quick step confirms it is really you.</p>'
        || public.listing_claim_email_card(v_plain, public.listing_claim_email_city(p_type, p_id),
             'https://queer.guide/' || p_type || '/' || (v_listing->>'slug'))
        || '<p style="margin:0 0 12px;">Open the link within 24 hours, signed in with the same account, and you can start editing right away.</p>'
        || '<p style="margin:16px 0 0;font-size:13px;color:#3d3d3a;">Not you? Open the link and choose “This wasn''t me”, or ignore this email. queer.guide never asks for your password.</p>',
      'text', 'Great to have you! You asked to manage ' || v_plain || ' on queer.guide. One quick step confirms it is really you. '
        || 'Open the link within 24 hours, signed in with the same account: ' || v_link
        || ' Not you? Open the link and choose "This wasn''t me", or ignore this email. queer.guide never asks for your password.',
      'headers', '{}'::jsonb,
      'wrap', jsonb_build_object(
        'heading', 'One click and it''s yours',
        'message_class', 'account',
        'action', jsonb_build_object('label', 'Confirm and manage', 'url', v_link),
        'reason', 'You get this email because this address is shown on the ' || v_plain || ' listing.')),
    'listing_claim_code',
    now() + interval '24 hours',
    null);
  return jsonb_build_object('masked_email', public.listing_claim_mask_email(v_email), 'expires_at', now() + interval '24 hours');
end;
$$;

create or replace function api_private.notify_listing_claim_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text; v_ps jsonb; v_test boolean;
  v_link constant text := 'https://queer.guide/hub/listings';
  v_plain text := regexp_replace(new.listing_name, '[[:cntrl:]]', ' ', 'g');
  v_name text := replace(replace(replace(replace(v_plain, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
  v_notes text := replace(replace(replace(replace(coalesce(new.review_notes, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
  v_from text := 'The Queer Guide <noreply@queer.guide>';
  v_subject text; v_html text; v_text text; v_heading text; v_class text := 'account';
  v_action text := 'Your listings'; v_reason text := 'You get this email because you asked to manage a listing on queer.guide.';
  v_listing jsonb; v_payload jsonb;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status not in ('pending', 'verified', 'rejected', 'revoked') then return new; end if;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = new.user_id and u.email_confirmed_at is not null;
  if v_email is null then return new; end if;
  select p.privacy_settings, coalesce(p.is_test_account, false) into v_ps, v_test from public.profiles p where p.user_id = new.user_id;
  if coalesce(v_test, false) then return new; end if;

  if coalesce(v_ps->>'discreet_notifications', 'false') = 'true' then
    -- Not wrapped: the branded shell would name the site discreet mode hides.
    v_payload := jsonb_build_object('category', 'transactional', 'from', 'Notifications <noreply@kampa.app>', 'to', v_email,
      'subject', 'You have a new notification',
      'html', '<p>You have a new notification. Sign in to see it.</p><p><a href="' || v_link || '">Sign in</a></p>',
      'text', 'You have a new notification. Sign in to see it: ' || v_link, 'headers', '{}'::jsonb);
  else
    case new.status
      when 'pending' then
        v_subject := 'We received your claim for ' || v_plain;
        v_heading := 'Thanks, we''re on it';
        v_html := '<p style="margin:0 0 12px;">Thank you for claiming <strong>' || v_name || '</strong>! A person on our team checks every claim to keep listings safe. We will email you as soon as it is done, usually within a few days.</p>';
      when 'verified' then
        v_subject := 'You now manage ' || v_plain || ' on queer.guide';
        v_heading := 'Welcome, ' || v_plain || ' is yours';
        v_class := 'receipt';
        v_action := 'Edit the listing';
        begin
          v_listing := public.listing_owner_snapshot(new.entity_type, new.entity_id);
        exception when others then v_listing := null;
        end;
        v_html := '<p style="margin:0 0 12px;">Welcome aboard! You now manage <strong>' || v_name || '</strong> on queer.guide.</p>'
          || case when v_listing->>'slug' is not null then public.listing_claim_email_card(v_plain,
               public.listing_claim_email_city(new.entity_type, new.entity_id),
               'https://queer.guide/' || new.entity_type || '/' || (v_listing->>'slug')) else '' end
          || '<p style="margin:0 0 12px;">A good start: add a few photos, check your opening hours, and tell visitors what makes your place welcoming.</p>';
      when 'rejected' then
        v_subject := 'Your claim for ' || v_plain || ' was not approved';
        v_heading := 'We couldn''t confirm it yet';
        v_html := '<p style="margin:0 0 12px;">Thanks for your claim for <strong>' || v_name || '</strong>. This time we could not confirm that you run it.</p>'
          || case when v_notes <> '' then '<p style="margin:0 0 12px;padding:12px 14px;background-color:#EDEDE6;border-radius:12px;"><strong>Reason:</strong> ' || v_notes || '</p>' else '' end
          || '<p style="margin:0 0 12px;">No problem: you can claim again any time with a bit more proof, for example an email address on your own domain or a code on your website.</p>';
      else
        v_subject := 'Your access to ' || v_plain || ' was removed';
        v_heading := 'Your access has ended';
        v_reason := 'You get this email because you managed a listing on queer.guide.';
        v_html := '<p style="margin:0 0 12px;">Your access to manage <strong>' || v_name || '</strong> has ended. Thank you for looking after it.</p>'
          || case when v_notes <> '' then '<p style="margin:0 0 12px;padding:12px 14px;background-color:#EDEDE6;border-radius:12px;"><strong>Reason:</strong> ' || v_notes || '</p>' else '' end
          || '<p style="margin:0 0 12px;">If this is a mistake, you can claim the listing again from the listing page.</p>';
    end case;
    v_text := regexp_replace(v_html, '<[^>]+>', ' ', 'g') || ' ' || v_link;
    v_payload := jsonb_build_object('category', 'transactional', 'from', v_from, 'to', v_email, 'subject', v_subject,
      'html', v_html, 'text', v_text, 'headers', '{}'::jsonb,
      'wrap', jsonb_build_object('heading', v_heading, 'message_class', v_class, 'reason', v_reason,
        'action', jsonb_build_object('label', v_action, 'url', v_link)));
  end if;

  perform public.email_enqueue(
    'listing-claim:' || new.id::text || ':' || new.status || ':' || floor(extract(epoch from clock_timestamp()) * 1000000)::bigint::text,
    v_email, v_payload, 'listing_claim_status', now() + interval '7 days', new.user_id);
  return new;
exception when others then
  -- The claim decision stands either way; the audit row is the record.
  raise warning 'notify_listing_claim_status %: %', new.id, sqlerrm;
  return new;
end;
$$;
