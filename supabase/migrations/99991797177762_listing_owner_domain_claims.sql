-- Listing claims: verify by email domain, and tell claimants what happened.
--
-- 1. listing_claim_domain_matches(email, website): the account email's domain
--    is the listing website's host or a parent/child of it, and is not a
--    freemail provider. One implementation; the invitation PRs reuse it.
-- 2. claim_listing_by_email_domain(type, id): a confirmed account whose email
--    passes (1) becomes the verified owner of an organization, venue or hotel
--    with no admin step. Events and products are excluded: their website is
--    often a ticketing or shop platform, not the owner's own domain.
-- 3. listing_ownership_options(type, id): tells the claim form whether (2)
--    is available to the signed-in user.
-- 4. A trigger on listing_owner_claims queues a transactional email to the
--    claimant on pending / verified / rejected / revoked. A failure to queue
--    never blocks the claim.

create function public.listing_claim_website_host(p_website text)
returns text language sql immutable set search_path = '' as $$
  select nullif(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(lower(btrim(coalesce(p_website, ''))), '^[a-z][a-z0-9+.-]*://', ''),
        '^[^/@]*@', ''),
      '[/?#:].*$', ''),
    '^www\.', ''),
  '');
$$;

create function public.listing_claim_domain_matches(p_email text, p_website text)
returns boolean language sql immutable set search_path = '' as $$
  with x as (
    select lower(btrim(split_part(coalesce(p_email, ''), '@', 2))) as ed,
           public.listing_claim_website_host(p_website) as wd,
           position('@' in coalesce(p_email, '')) > 0 as has_at
  )
  select coalesce(
    has_at and ed like '%.%' and wd like '%.%'
    and ed <> all (array[
      'gmail.com','googlemail.com','hotmail.com','hotmail.de','hotmail.fr','outlook.com','outlook.de',
      'live.com','msn.com','yahoo.com','yahoo.de','yahoo.fr','icloud.com','me.com','mac.com','aol.com',
      'gmx.de','gmx.net','gmx.ch','gmx.at','web.de','t-online.de','freenet.de','proton.me','protonmail.com',
      'bluewin.ch','hispeed.ch','sunrise.ch','orange.fr','free.fr','laposte.net','libero.it','virgilio.it',
      'mail.ru','yandex.ru','qq.com','163.com','naver.com'])
    and (ed = wd or right(wd, length(ed) + 1) = '.' || ed or right(ed, length(wd) + 1) = '.' || wd),
    false)
  from x;
$$;

revoke all on function public.listing_claim_website_host(text), public.listing_claim_domain_matches(text, text)
  from public, anon, authenticated;

create function public.listing_ownership_options(p_type text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text; v_listing jsonb;
begin
  if p_type not in ('organizations','venues','hotels') then return jsonb_build_object('domain_match', false); end if;
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return jsonb_build_object('domain_match', false); end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  return jsonb_build_object('domain_match',
    public.listing_claim_domain_matches(v_email, v_listing->'values'->>'website'));
exception when no_data_found then
  return jsonb_build_object('domain_match', false);
end;
$$;

create function public.claim_listing_by_email_domain(p_type text, p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_email text; v_listing jsonb; v_host text; v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_type not in ('organizations','venues','hotels') then
    raise exception 'Email-domain verification is not available for this listing type' using errcode = '22023';
  end if;
  select email into v_email from auth.users where id = v_uid and email_confirmed_at is not null;
  if v_email is null then
    raise exception 'Verify your account email before requesting ownership' using errcode = '42501';
  end if;
  v_listing := public.listing_owner_snapshot(p_type, p_id);
  if not public.listing_claim_domain_matches(v_email, v_listing->'values'->>'website') then
    raise exception 'Your account email does not use this listing''s website domain' using errcode = '42501';
  end if;
  v_host := public.listing_claim_website_host(v_listing->'values'->>'website');
  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_id::text, 0));
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified') then
    raise exception 'Listing already has a verified owner';
  end if;
  insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
      evidence_url, evidence_notes, status, review_notes, reviewed_at)
  values (p_type, p_id, v_uid, v_email, v_listing->>'name', 'https://' || v_host,
      format('Automatic: account email domain %s matches the listing website %s.', split_part(v_email, '@', 2), v_host),
      'verified', 'Verified automatically: account email domain matches the listing website.', now())
  on conflict (entity_type, entity_id, user_id) do update
    set status = 'verified', evidence_url = excluded.evidence_url, evidence_notes = excluded.evidence_notes,
        contact_email = excluded.contact_email, review_notes = excluded.review_notes,
        reviewed_by = null, reviewed_at = now(), updated_at = now()
    where listing_owner_claims.status in ('pending', 'withdrawn')
  returning id into v_id;
  if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;
  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
    values (v_id, v_uid, 'verified_by_domain', jsonb_build_object('email_domain', split_part(v_email, '@', 2), 'website_host', v_host));
  return v_id;
end;
$$;

revoke all on function public.listing_ownership_options(text, uuid), public.claim_listing_by_email_domain(text, uuid)
  from public, anon;
grant execute on function public.listing_ownership_options(text, uuid), public.claim_listing_by_email_domain(text, uuid)
  to authenticated;

create function api_private.notify_listing_claim_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text; v_ps jsonb; v_test boolean;
  v_link constant text := 'https://queer.guide/hub/listings';
  v_name text := replace(replace(replace(replace(new.listing_name, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
  v_notes text := replace(replace(replace(replace(coalesce(new.review_notes, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
  v_from text := 'The Queer Guide <noreply@queer.guide>';
  v_subject text; v_lead text; v_text text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status not in ('pending', 'verified', 'rejected', 'revoked') then return new; end if;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = new.user_id and u.email_confirmed_at is not null;
  if v_email is null then return new; end if;
  select p.privacy_settings, coalesce(p.is_test_account, false) into v_ps, v_test from public.profiles p where p.user_id = new.user_id;
  if coalesce(v_test, false) then return new; end if;

  if coalesce(v_ps->>'discreet_notifications', 'false') = 'true' then
    v_from := 'Notifications <noreply@kampa.app>';
    v_subject := 'You have a new notification';
    v_lead := 'You have a new notification. Sign in to see it.';
    v_text := v_lead || ' ' || v_link;
    v_notes := '';
  else
    case new.status
      when 'pending' then
        v_subject := 'We received your claim for ' || new.listing_name;
        v_lead := 'We received your claim for <strong>' || v_name || '</strong>. We will email you when it is decided.';
      when 'verified' then
        v_subject := 'You now manage ' || new.listing_name || ' on queer.guide';
        v_lead := 'Your claim for <strong>' || v_name || '</strong> is verified. You can edit the listing now.';
      when 'rejected' then
        v_subject := 'Your claim for ' || new.listing_name || ' was not approved';
        v_lead := 'Your claim for <strong>' || v_name || '</strong> was not approved.';
      else
        v_subject := 'Your access to ' || new.listing_name || ' was removed';
        v_lead := 'Your access to manage <strong>' || v_name || '</strong> was removed.';
    end case;
    v_text := regexp_replace(v_lead, '<[^>]+>', '', 'g')
      || case when new.status in ('rejected', 'revoked') and new.review_notes is not null then ' Reason: ' || new.review_notes else '' end
      || ' ' || v_link;
  end if;

  perform public.email_enqueue(
    'listing-claim:' || new.id::text || ':' || new.status || ':' || floor(extract(epoch from new.updated_at))::bigint::text,
    v_email,
    jsonb_build_object('category', 'transactional', 'from', v_from, 'to', v_email, 'subject', v_subject,
      'html', '<p>' || v_lead || '</p>'
        || case when new.status in ('rejected', 'revoked') and v_notes <> '' then '<p>Reason: ' || v_notes || '</p>' else '' end
        || '<p><a href="' || v_link || '">Your listings</a></p>',
      'text', v_text, 'headers', '{}'::jsonb),
    'listing_claim_status',
    now() + interval '7 days',
    new.user_id);
  return new;
exception when others then
  -- The claim decision stands either way; the audit row is the record.
  return new;
end;
$$;
revoke all on function api_private.notify_listing_claim_status() from public, anon, authenticated;

create trigger listing_owner_claims_notify
  after insert or update of status on public.listing_owner_claims
  for each row execute function api_private.notify_listing_claim_status();
