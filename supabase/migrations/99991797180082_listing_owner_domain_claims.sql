-- Listing claims: verify by email domain, and tell claimants what happened.
--
-- 1. listing_claim_domain_matches(email, website): the account email's domain
--    is the listing website's host or a parent/child of it, and is not a
--    freemail provider. One implementation; the invitation PRs reuse it.
-- 2. claim_listing_by_email_domain(type, id): a confirmed account whose email
--    passes (1) claims an organization, venue or hotel. The claim is verified
--    at once only when the listing owns the whole host: the website is a root
--    (or language root) URL, the listing is not safety-gated and the website
--    was not edited in the last 30 days. Otherwise it becomes a pending claim
--    for admin review. Events and products are excluded: their website is
--    often a ticketing or shop platform, not the owner's own domain.
-- 3. listing_ownership_options(type, id): tells the claim form whether (2)
--    matches and whether it would be instant, using the same decision.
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
    select lower(btrim(coalesce(substring(p_email from '@([^@]+)$'), ''))) as ed,
           public.listing_claim_website_host(p_website) as wd
  )
  select coalesce(
    ed <> '' and ed like '%.%' and wd like '%.%'
    and ed <> all (array[
      'gmail.com','googlemail.com','hotmail.com','hotmail.de','hotmail.fr','outlook.com','outlook.de',
      'live.com','msn.com','yahoo.com','yahoo.de','yahoo.fr','icloud.com','me.com','mac.com','aol.com',
      'gmx.de','gmx.net','gmx.ch','gmx.at','web.de','t-online.de','freenet.de','proton.me','protonmail.com',
      'bluewin.ch','hispeed.ch','sunrise.ch','orange.fr','free.fr','laposte.net','libero.it','virgilio.it',
      'mail.ru','yandex.ru','qq.com','163.com','naver.com',
      'gmx.com','mail.com','yahoo.co.uk','hotmail.co.uk','outlook.fr','live.de','pm.me','protonmail.ch',
      'tutanota.com','zoho.com','yandex.com','wanadoo.fr','sfr.fr','btinternet.com','comcast.net'])
    and (ed = wd or right(wd, length(ed) + 1) = '.' || ed or right(ed, length(wd) + 1) = '.' || wd),
    false)
  from x;
$$;

-- True for no path, "/" or a single language segment ("/de", "/en-gb/"). Any query, fragment or
-- backslash makes it false: they can all smuggle a page ("/?page_id=x", "/#/x", "queer\@uzh.ch")
-- onto a host the listing may not own. Anything deeper is a page on a shared host (uzh.ch/queer-students).
create function public.listing_claim_website_is_root(p_website text)
returns boolean language sql immutable set search_path = '' as $$
  select public.listing_claim_website_host(p_website) is not null
    and p_website !~ '[?#]' and strpos(p_website, '\') = 0
    and coalesce(substring(
      regexp_replace(lower(btrim(p_website)), '^[a-z][a-z0-9+.-]*://', '')
      from '^[^/]*(/.*)$'), '') ~ '^/?([a-z]{2}(-[a-z]{2})?)?/?$';
$$;

revoke all on function public.listing_claim_website_host(text), public.listing_claim_domain_matches(text, text),
  public.listing_claim_website_is_root(text) from public, anon, authenticated;

-- One decision for the claim form and the claim RPC. NULL means the domain claim is instant;
-- otherwise the text says why an admin must review it. Callers check the domain match first.
create function public.listing_claim_domain_review_reason(p_type text, p_id uuid, p_email text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_website text; v_gated boolean; v_reasons text[] := '{}'; v_ed text; v_host text;
begin
  v_website := public.listing_owner_snapshot(p_type, p_id)->'values'->>'website';
  v_ed := lower(btrim(coalesce(substring(p_email from '@([^@]+)$'), '')));
  v_host := public.listing_claim_website_host(v_website);
  execute format('select (to_jsonb(t)->>''safety_gated'')::boolean from public.%I t where id = $1', p_type) into v_gated using p_id;
  if not public.listing_claim_website_is_root(v_website) then
    v_reasons := array_append(v_reasons, 'website is a page on a shared host');
  end if;
  -- x@uzh.ch must not own queer.uzh.ch: a subdomain may belong to a different team.
  if v_ed <> '' and v_host <> v_ed and right(v_host, length(v_ed) + 1) = '.' || v_ed then
    v_reasons := array_append(v_reasons, 'website is on a subdomain of the email domain');
  end if;
  if coalesce(v_gated, false) then
    v_reasons := array_append(v_reasons, 'listing is in a high-risk country');
  end if;
  if exists (select 1 from public.content_revisions r where r.source_table = p_type and r.source_id = p_id
      and 'website' = any(r.changed_fields) and r.created_at > now() - interval '30 days') then
    v_reasons := array_append(v_reasons, 'website changed recently');
  end if;
  return nullif(array_to_string(v_reasons, '; '), '');
end;
$$;
revoke all on function public.listing_claim_domain_review_reason(text, uuid, text) from public, anon, authenticated;

create function public.listing_ownership_options(p_type text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text; v_match boolean;
begin
  if p_type not in ('organizations','venues','hotels') then
    return jsonb_build_object('domain_match', false, 'domain_instant', false);
  end if;
  select email into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return jsonb_build_object('domain_match', false, 'domain_instant', false); end if;
  v_match := public.listing_claim_domain_matches(v_email, public.listing_owner_snapshot(p_type, p_id)->'values'->>'website');
  return jsonb_build_object('domain_match', v_match,
    'domain_instant', v_match and public.listing_claim_domain_review_reason(p_type, p_id, v_email) is null);
exception when no_data_found then
  return jsonb_build_object('domain_match', false, 'domain_instant', false);
end;
$$;

create function public.claim_listing_by_email_domain(p_type text, p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_email text; v_listing jsonb; v_host text; v_id uuid; v_reason text; v_domain text;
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
  v_domain := substring(v_email from '@([^@]+)$');
  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_id::text, 0));
  if exists (select 1 from public.listing_owner_claims where entity_type = p_type and entity_id = p_id and status = 'verified') then
    raise exception 'Listing already has a verified owner';
  end if;
  v_reason := public.listing_claim_domain_review_reason(p_type, p_id, v_email);

  if v_reason is null then
    insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
        evidence_url, evidence_notes, status, review_notes, reviewed_at)
    values (p_type, p_id, v_uid, v_email, v_listing->>'name', 'https://' || v_host,
        format('Automatic: account email domain %s matches the listing website %s.', v_domain, v_host),
        'verified', 'Verified automatically: account email domain matches the listing website.', now())
    on conflict (entity_type, entity_id, user_id) do update
      set status = 'verified', evidence_url = excluded.evidence_url, evidence_notes = excluded.evidence_notes,
          contact_email = excluded.contact_email, review_notes = excluded.review_notes,
          reviewed_by = null, reviewed_at = now(), updated_at = now()
      where listing_owner_claims.status in ('pending', 'withdrawn')
    returning id into v_id;
    -- A rejected or revoked claimant stays refused: an admin decision is not overridden by automation.
    if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;
    insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
      values (v_id, v_uid, 'verified_by_domain', jsonb_build_object('email_domain', v_domain, 'website_host', v_host));
    return v_id;
  end if;

  -- Domain matches but the listing does not clearly own the host: queue for admin review.
  select id into v_id from public.listing_owner_claims
    where entity_type = p_type and entity_id = p_id and user_id = v_uid and status = 'pending';
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.listing_owner_claims where user_id = v_uid and status = 'pending') >= 20 then
    raise exception 'Finish your pending claims before submitting more';
  end if;
  insert into public.listing_owner_claims(entity_type, entity_id, user_id, contact_email, listing_name,
      evidence_url, evidence_notes)
  values (p_type, p_id, v_uid, v_email, v_listing->>'name', 'https://' || v_host,
      format('Automatic: account email domain %s matches the listing website %s, but it needs review: %s.', v_domain, v_host, v_reason))
  on conflict (entity_type, entity_id, user_id) do update
    set status = 'pending', evidence_url = excluded.evidence_url, evidence_notes = excluded.evidence_notes,
        contact_email = excluded.contact_email, review_notes = null, reviewed_by = null, reviewed_at = null, updated_at = now()
    where listing_owner_claims.status = 'withdrawn'
  returning id into v_id;
  if v_id is null then raise exception 'This claim was declined or revoked; contact support'; end if;
  insert into public.listing_owner_audit(claim_id, actor_id, action, changes)
    values (v_id, v_uid, 'requested_by_domain',
      jsonb_build_object('email_domain', v_domain, 'website_host', v_host, 'review_reason', v_reason));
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
  v_plain text := regexp_replace(new.listing_name, '[[:cntrl:]]', ' ', 'g');
  v_name text := replace(replace(replace(replace(v_plain, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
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
        v_subject := 'We received your claim for ' || v_plain;
        v_lead := 'We received your claim for <strong>' || v_name || '</strong>. We will email you when it is decided.';
      when 'verified' then
        v_subject := 'You now manage ' || v_plain || ' on queer.guide';
        v_lead := 'Your claim for <strong>' || v_name || '</strong> is verified. You can edit the listing now.';
      when 'rejected' then
        v_subject := 'Your claim for ' || v_plain || ' was not approved';
        v_lead := 'Your claim for <strong>' || v_name || '</strong> was not approved.';
      else
        v_subject := 'Your access to ' || v_plain || ' was removed';
        v_lead := 'Your access to manage <strong>' || v_name || '</strong> was removed.';
    end case;
    v_text := regexp_replace(v_lead, '<[^>]+>', '', 'g')
      || case when new.status in ('rejected', 'revoked') and new.review_notes is not null then ' Reason: ' || new.review_notes else '' end
      || ' ' || v_link;
  end if;

  perform public.email_enqueue(
    'listing-claim:' || new.id::text || ':' || new.status || ':' || floor(extract(epoch from clock_timestamp()) * 1000000)::bigint::text,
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
  raise warning 'notify_listing_claim_status %: %', new.id, sqlerrm;
  return new;
end;
$$;
revoke all on function api_private.notify_listing_claim_status() from public, anon, authenticated;

create trigger listing_owner_claims_notify
  after insert or update of status on public.listing_owner_claims
  for each row execute function api_private.notify_listing_claim_status();
