-- Organisation social links: none point at a listing or scrape-source site
-- (checked against listing_source_hosts, 2026-12-19). Twelve are malformed and
-- are fixed here; each UPDATE only fires while the broken value is present.

-- Typo'd or wrong domains: correct to the platform's own domain.
update public.organizations set social = jsonb_set(social, '{instagram}', '"https://www.instagram.com/ClearHealings1"')
 where id = 'f1099ffa-e1df-4830-a018-ea903d0989f5' and social->>'instagram' = 'https://www.instragram.com/ClearHealings1';
update public.organizations set social = jsonb_set(social, '{tiktok}', '"https://www.tiktok.com/@superpennie"')
 where id = 'a15932d6-4c36-4f84-ab96-7aaddbc81a2e' and social->>'tiktok' = 'https://www.titktok.com/@superpennie';
-- telegram.com is a newspaper; Telegram profiles live on t.me.
update public.organizations set social = jsonb_set(social, '{telegram}', '"https://t.me/up4drea"')
 where id = '161a73c7-6d18-4c15-b25d-09a1db9ae9a6' and social->>'telegram' = 'https://telegram.com/up4drea';
update public.organizations set social = jsonb_set(social, '{discord}', '"https://discord.gg/rSwVv45KC7"')
 where id = 'c0718d03-d6ce-434e-9ffb-747cd85c6946' and social->>'discord' = 'https://https//discord.gg/rSwVv45KC7';

-- Filed under the wrong platform: re-key.
update public.organizations set social = (social - 'behance') || jsonb_build_object('instagram', social->>'behance')
 where id = '9f82922e-6d52-4e17-a551-d4c210a019a3' and social->>'behance' = 'https://www.instagram.com/tiseconsultingandtherapy'
   and not social ? 'instagram';
update public.organizations set social = (social - 'meetup') || jsonb_build_object('whatsapp', social->>'meetup')
 where id = 'ccda710b-36fd-4b58-bf0e-f9693305d47a' and social->>'meetup' = 'https://chat.whatsapp.com/JadJ6iCD3z6G5vKzuTi61J'
   and not social ? 'whatsapp';

-- "Instagram" that is the organisation's own website (already in website).
update public.organizations set social = social - 'instagram'
 where id = '42d749d7-a471-441b-b295-73e98adad54e' and social->>'instagram' = 'https://noodlecat.studio/';
update public.organizations set social = social - 'instagram'
 where id = '119df0bd-a427-403d-a2b7-232251ab390b' and social->>'instagram' = 'https://yourjourneycaptured.com/';

-- A platform's bare homepage is not a profile.
update public.organizations o
   set social = (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
                   from jsonb_each(o.social) e(k, v)
                  where not (jsonb_typeof(v) = 'string'
                    and v #>> '{}' ~* '^https?://(www\.|m\.)?(instagram|facebook|twitter|x|tiktok|youtube|linkedin|threads)\.(com|net)/?$'))
 where jsonb_typeof(o.social) = 'object'
   and exists (select 1 from jsonb_each_text(o.social) e(k, v)
                where v ~* '^https?://(www\.|m\.)?(instagram|facebook|twitter|x|tiktok|youtube|linkedin|threads)\.(com|net)/?$');

do $verify$
begin
  if exists (select 1 from public.organizations o, jsonb_each_text(o.social) e(k, v)
              where jsonb_typeof(o.social) = 'object'
                and (v ~* '//(www\.)?(instragram|titktok)\.com' or v ~* '^https?://telegram\.com/' or v ~* '^https?://https'
                     or v ~* '^https?://(www\.|m\.)?(instagram|facebook|twitter|x|tiktok|youtube|linkedin|threads)\.(com|net)/?$')) then
    raise exception 'P1 failed: a malformed organisation social link remains';
  end if;
end $verify$;
