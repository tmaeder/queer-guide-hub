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
