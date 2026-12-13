-- Avoid a per-URL SQL scan of the platform vocabulary while seeding the catalog.
create or replace function public.contact_social_platform(p_url text)
returns text language plpgsql immutable set search_path = pg_catalog as $$
declare
  hosts constant jsonb := '{"instagram.com":"instagram","facebook.com":"facebook","fb.com":"facebook","twitter.com":"twitter","x.com":"twitter","tiktok.com":"tiktok","youtube.com":"youtube","youtu.be":"youtube","threads.net":"threads","threads.com":"threads","bsky.app":"bluesky","linkedin.com":"linkedin","t.me":"telegram","telegram.me":"telegram","github.com":"github","reddit.com":"reddit","twitch.tv":"twitch","spotify.com":"spotify","soundcloud.com":"soundcloud","pinterest.com":"pinterest","snapchat.com":"snapchat","discord.gg":"discord","discord.com":"discord","medium.com":"medium","patreon.com":"patreon","ko-fi.com":"kofi","mastodon.social":"mastodon","onlyfans.com":"onlyfans","fansly.com":"fansly","fetlife.com":"fetlife","joyclub.de":"joyclub","joyclub.com":"joyclub","romeo.com":"romeo","planetromeo.com":"romeo","gayromeo.com":"romeo","grindr.com":"grindr","scruff.com":"scruff","recon.com":"recon"}'::jsonb;
  authority text := lower(btrim(p_url));
  url_host text;
  platform_key text;
begin
  if authority is null or authority='' then return null; end if;
  if authority like 'https://%' then authority:=substr(authority,9);
  elsif authority like 'http://%' then authority:=substr(authority,8);
  elsif strpos(authority,'://')>0 then return null;
  end if;
  authority:=split_part(split_part(split_part(authority,'/',1),'?',1),'#',1);
  if authority !~ '^[^:@[:space:]]+(:[0-9]+)?$' then return null; end if;
  url_host:=split_part(authority,':',1);
  if url_host in ('l.facebook.com','lm.facebook.com') and p_url ~* '/l[.]php([?#]|$)' then return null; end if;
  loop
    platform_key:=hosts->>url_host;
    if platform_key is not null then return platform_key; end if;
    if strpos(url_host,'.')=0 then return null; end if;
    url_host:=substr(url_host,strpos(url_host,'.')+1);
  end loop;
end;
$$;
