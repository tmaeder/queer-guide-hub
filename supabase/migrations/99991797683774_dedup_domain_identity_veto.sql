-- A shared website domain is not evidence that two records are the same place.
--
-- Three duplicate finders treat an equal website domain as near-proof:
--   find_venue_duplicate_candidates         domain_proximity  0.95 (venue auto-merge is 0.90)
--   find_organization_duplicate_candidates  domain_exact      0.90
--   find_hotel_duplicate_candidates         website_name      0.90 (name similarity >= 0.35)
-- Measured on live venues: facebook.com 554, tinyurl.com 369,
-- display-magazin.ch 311, misterbandb.com 311, marriott.com 127; 3,037 venues
-- share a domain with another venue. Every one of those is a listing site, a
-- social profile, a link shortener or a chain, so a domain match between them
-- proposes merging unrelated places.
--
-- dedup_domain_is_identity() admits a domain only when it is not a listing
-- site (listing_source_hosts), not a social platform, and held by at most one
-- live record of that type. The arms are patched in place from the live
-- definitions (exactly-once anchors) rather than restated.
--
-- venues.website_domain had no index, so the venue arm scanned the table on
-- every call; it gets one here.

create index if not exists venues_website_domain_live_idx
  on public.venues (website_domain) where duplicate_of_id is null and website_domain is not null;

create or replace function public.dedup_domain_is_identity(p_domain text, p_table text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  d text := lower(btrim(p_domain));
  n int;
begin
  if d is null or d = '' or d !~ '\.' then
    return false;
  end if;
  if public.listing_source_kind('https://' || d || '/') is not null
     or public.contact_social_platform('https://' || d || '/') is not null then
    return false;
  end if;
  if p_table = 'venues' then
    select count(*) into n from (
      select 1 from public.venues v
       where v.website_domain = d and v.duplicate_of_id is null limit 2) x;
  elsif p_table = 'organizations' then
    select count(*) into n from (
      select 1 from public.organizations o
       where lower(o.website_domain) = d limit 2) x;
  elsif p_table = 'hotels' then
    select count(*) into n from (
      select 1 from public.hotels h
       where lower(substring(h.website from 'https?://(?:www\.)?([^/:?#]+)')) = d limit 2) x;
  else
    raise exception 'dedup_domain_is_identity: unknown table %', p_table using errcode = '22023';
  end if;
  return n <= 1;
end;
$$;

revoke all on function public.dedup_domain_is_identity(text, text) from public, anon;
grant execute on function public.dedup_domain_is_identity(text, text) to authenticated, service_role;

do $patch$
declare
  v_sig regprocedure;
  v_src text;
  v_from text;
  v_to text;
begin
  v_sig := 'public.find_venue_duplicate_candidates(text,text,text,text,numeric,numeric,uuid,integer,text,text,text)'::regprocedure;
  v_src := pg_get_functiondef(v_sig);
  v_from := 'WHERE p_website_domain IS NOT NULL AND v.website_domain = p_website_domain AND v.duplicate_of_id IS NULL';
  v_to := v_from || ' AND public.dedup_domain_is_identity(p_website_domain, ''venues'')';
  if position('dedup_domain_is_identity' in regexp_replace(pg_get_functiondef(v_sig), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'venue domain arm anchor not found exactly once';
    end if;
    execute replace(v_src, v_from, v_to);
  end if;

  v_sig := 'public.find_organization_duplicate_candidates(text,text,integer)'::regprocedure;
  v_src := pg_get_functiondef(v_sig);
  v_from := $a$SELECT o.id, 'domain_exact', 0.90
    FROM public.organizations o
    WHERE p_website_domain IS NOT NULL AND o.website_domain IS NOT NULL
      AND lower(o.website_domain) = lower(btrim(p_website_domain))$a$;
  v_to := v_from || $a$
      AND public.dedup_domain_is_identity(p_website_domain, 'organizations')$a$;
  if position('dedup_domain_is_identity' in regexp_replace(pg_get_functiondef(v_sig), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'organization domain arm anchor not found exactly once';
    end if;
    execute replace(v_src, v_from, v_to);
  end if;

  v_sig := 'public.find_hotel_duplicate_candidates(text,text,text,text,numeric,numeric,uuid,jsonb,text,integer,text)'::regprocedure;
  v_src := pg_get_functiondef(v_sig);
  v_from := $a$AND lower(substring(h.website FROM 'https?://(?:www\.)?([^/:?#]+)')) = lower(p_website_domain)$a$;
  v_to := v_from || $a$
      AND public.dedup_domain_is_identity(p_website_domain, 'hotels')$a$;
  if position('dedup_domain_is_identity' in regexp_replace(pg_get_functiondef(v_sig), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'hotel domain arm anchor not found exactly once';
    end if;
    execute replace(v_src, v_from, v_to);
  end if;
end $patch$;

do $verify$
begin
  if public.dedup_domain_is_identity('facebook.com', 'venues')
     or public.dedup_domain_is_identity('misterbandb.com', 'venues')
     or public.dedup_domain_is_identity('display-magazin.ch', 'organizations')
     or public.dedup_domain_is_identity(null, 'venues') then
    raise exception 'P1 failed: a listing/social domain counts as identity';
  end if;
  if not public.dedup_domain_is_identity('no-venue-has-this-domain.example', 'venues') then
    raise exception 'P2 failed: an unshared domain is refused';
  end if;
  if position('dedup_domain_is_identity' in regexp_replace(pg_get_functiondef('public.find_venue_duplicate_candidates(text,text,text,text,numeric,numeric,uuid,integer,text,text,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('dedup_domain_is_identity' in regexp_replace(pg_get_functiondef('public.find_organization_duplicate_candidates(text,text,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('dedup_domain_is_identity' in regexp_replace(pg_get_functiondef('public.find_hotel_duplicate_candidates(text,text,text,text,numeric,numeric,uuid,jsonb,text,integer,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3 failed: a domain arm was not patched';
  end if;
end $verify$;
