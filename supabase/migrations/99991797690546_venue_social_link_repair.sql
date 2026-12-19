-- Venue social links: none point at a listing or scrape-source site (checked
-- against listing_source_hosts, 2026-12-19). Measured defects, repaired here:
--   52  "https://<handle>" in instagram/facebook: normalizeSocialLinks prefixed
--       https:// to a bare handle before reading it as one (fixed in
--       _shared/social.ts + src/lib/social/registry.ts). Rebuilt as the
--       profile URL; a bare website in that slot is dropped.
--    7  facebook holding an Instagram URL or the reverse: re-keyed (an
--       existing link under the right key wins).
--   23  a platform's bare homepage (https://www.facebook.com/): dropped.
--    1  telegram "@handle": rebuilt as https://t.me/<handle>.

with e as (
  select v.id, x.k, x.v, regexp_replace(x.k, '_\d+$', '') as base,
         substring(x.v from '^https?://([^/?#]+)') as host
    from public.venues v,
         jsonb_each_text(v.social_links) x(k, v)
   where jsonb_typeof(v.social_links) = 'object' and v.duplicate_of_id is null
), fixed as (
  select id, k as old_k, v as old_v,
         case
           when v ~* '^https?://(www\.|m\.)?(instagram|facebook|twitter|x|tiktok|youtube|linkedin|threads)\.(com|net)/?$' then null
           when base in ('instagram', 'facebook') and v ~* '^https?://'
                and v !~* '^https?://([a-z0-9-]+\.)*(instagram\.com|instagr\.am|facebook\.com|fb\.com|fb\.me)(/|$)' then
             case when host ~* '^www\.|\.(com|net|org|edu|gov|de|ch|at|fr|es|it|nl|be|uk|io|co|mx|info|biz|us|ca|au)$' then null
                  when base = 'instagram' then 'https://instagram.com/' || host
                  else 'https://www.facebook.com/' || host end
           when base = 'telegram' and v ~ '^@[A-Za-z0-9_]{3,}$' then 'https://t.me/' || substr(v, 2)
           else v
         end as new_v,
         case
           when base = 'facebook' and v ~* '^https?://([a-z0-9-]+\.)*instagram\.com/' then 'instagram'
           when base = 'instagram' and v ~* '^https?://([a-z0-9-]+\.)*facebook\.com/' then 'facebook'
           else k
         end as new_k
    from e
), changed as (
  select distinct id from fixed where new_v is distinct from old_v or new_k <> old_k
), rebuilt as (
  select f.id,
         coalesce(jsonb_object_agg(f.new_k, f.new_v order by (f.new_k = f.old_k), f.old_k)
                    filter (where f.new_v is not null), '{}'::jsonb) as social
    from fixed f join changed c on c.id = f.id
   group by f.id
)
update public.venues v set social_links = r.social
  from rebuilt r where v.id = r.id and v.social_links is distinct from r.social;

do $verify$
begin
  if exists (
    select 1 from public.venues v, jsonb_each_text(v.social_links) x(k, val)
     where jsonb_typeof(v.social_links) = 'object' and v.duplicate_of_id is null
       and (val ~* '^https?://(www\.|m\.)?(instagram|facebook|twitter|x|tiktok|youtube|linkedin|threads)\.(com|net)/?$'
            or (regexp_replace(k, '_\d+$', '') in ('instagram', 'facebook') and val ~* '^https?://[^./?#]+/?$'))) then
    raise exception 'P1 failed: a venue still links a bare homepage or https://<handle>';
  end if;
end $verify$;
