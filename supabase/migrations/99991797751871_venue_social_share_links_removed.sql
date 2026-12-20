-- Venue and organisation social links that are share buttons, posts or search pages, not profiles.
--
-- Measured 2026-12-19: 21 such values on live venues — facebook sharer.php /
-- share.php, twitter.com/share and /intent, t.me/share/url, an Instagram post
-- (/p/<id>) or an Instagram location page (/explore/locations). The registry
-- already hides them on the page; this removes them from the row.
--
-- Deliberately kept:
--   * facebook.com/p/<Name>-<id> — a Facebook page (newer pages use this path).
--     The registry treated it as an Instagram-style post and hid 93 venue
--     Facebook links; fixed in src/lib/social/registry.ts and its Deno twin.
--   * facebook.com/share/<code> — Facebook's "share profile" redirect, which
--     usually resolves to the page itself. Removing it would lose the link.

select set_config('app.actor', 'migration:99991797751871_venue_social_share_links_removed', true);

with junk as (
  select v.id, array_agg(k.key) keys
  from public.venues v, jsonb_each(v.social_links) k
  where v.duplicate_of_id is null
    and jsonb_typeof(v.social_links) = 'object'
    and jsonb_typeof(k.value) = 'string'
    and (
      (k.value #>> '{}') ~* '^https?://((www|m|web)\.)?facebook\.com/(sharer|sharer?\.php|share\.php)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://((www|mobile)\.)?(twitter|x)\.com/(share|intent)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(t\.me|telegram\.me)/share([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(www\.)?instagram\.com/(p|reels?|explore)/'
    )
  group by v.id
)
update public.venues v
set social_links = v.social_links - j.keys
from junk j
where v.id = j.id;

-- Organisations (column `social`): same patterns, 11 values on 2026-12-19.
with junk as (
  select o.id, array_agg(k.key) keys
  from public.organizations o, jsonb_each(o.social) k
  where jsonb_typeof(o.social) = 'object'
    and jsonb_typeof(k.value) = 'string'
    and (
      (k.value #>> '{}') ~* '^https?://((www|m|web)\.)?facebook\.com/(sharer|sharer?\.php|share\.php)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://((www|mobile)\.)?(twitter|x)\.com/(share|intent)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(t\.me|telegram\.me)/share([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(www\.)?instagram\.com/(p|reels?|explore)/'
    )
  group by o.id
)
update public.organizations o
set social = o.social - j.keys
from junk j
where o.id = j.id;

do $verify$
declare v_left int; v_fb_pages int;
begin
  select count(*) into v_left
  from public.venues v, jsonb_each(v.social_links) k
  where v.duplicate_of_id is null and jsonb_typeof(v.social_links) = 'object'
    and jsonb_typeof(k.value) = 'string'
    and ((k.value #>> '{}') ~* '^https?://((www|m|web)\.)?facebook\.com/(sharer|sharer?\.php|share\.php)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://((www|mobile)\.)?(twitter|x)\.com/(share|intent)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(t\.me|telegram\.me)/share([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(www\.)?instagram\.com/(p|reels?|explore)/');
  if v_left <> 0 then
    raise exception 'venue social: % share/post links remain', v_left;
  end if;

  select count(*) into v_left
  from public.organizations o, jsonb_each(o.social) k
  where jsonb_typeof(o.social) = 'object' and jsonb_typeof(k.value) = 'string'
    and ((k.value #>> '{}') ~* '^https?://((www|m|web)\.)?facebook\.com/(sharer|sharer?\.php|share\.php)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://((www|mobile)\.)?(twitter|x)\.com/(share|intent)([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(t\.me|telegram\.me)/share([/?#]|$)'
      or (k.value #>> '{}') ~* '^https?://(www\.)?instagram\.com/(p|reels?|explore)/');
  if v_left <> 0 then
    raise exception 'organization social: % share/post links remain', v_left;
  end if;

  -- The Facebook /p/ pages must survive.
  select count(*) into v_fb_pages
  from public.venues v, jsonb_each(v.social_links) k
  where v.duplicate_of_id is null and jsonb_typeof(v.social_links) = 'object'
    and (k.value #>> '{}') ~* '^https?://((www|m|web)\.)?facebook\.com/p/[^/?#]+';
  if v_fb_pages = 0 then
    raise exception 'venue social: Facebook /p/ page links were removed';
  end if;
end
$verify$;
