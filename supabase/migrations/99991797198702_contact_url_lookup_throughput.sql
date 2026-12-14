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

-- Priority sorting runs once per imported URL; keep it in the batch SQL.
create or replace function public.seed_contact_url_jobs(p_limit integer default 1000)
returns integer language plpgsql security definer set search_path = pg_catalog, public as $$
declare spec record; last_seen uuid; scanned integer; inserted integer; total integer := 0;
begin
  for spec in select * from public.contact_url_backfill where not completed for update skip locked loop
    execute format('with batch as materialized (
      select %I as id,%I as website,coalesce(%I,''{}''::jsonb) as social,%s as domain
      from public.%I where ($1 is null or %I>$1) order by %I limit $2
    ), queued as (
      insert into public.contact_url_jobs(entity_table,entity_id,website_column,social_column,website,social,next_attempt_at)
      select %L,id,%L,%L,website,social,now()+case when website ~* ''^(https?://)?([a-z0-9-]+[.])*(instagram[.]com|facebook[.]com|fb[.]com|twitter[.]com|x[.]com|tiktok[.]com|youtube[.]com|youtu[.]be|threads[.]net|threads[.]com|bsky[.]app|linkedin[.]com|t[.]me|telegram[.]me|github[.]com|reddit[.]com|twitch[.]tv|spotify[.]com|soundcloud[.]com|pinterest[.]com|snapchat[.]com|discord[.]gg|discord[.]com|medium[.]com|patreon[.]com|ko-fi[.]com|mastodon[.]social|onlyfans[.]com|fansly[.]com|fetlife[.]com|joyclub[.]de|joyclub[.]com|romeo[.]com|planetromeo[.]com|gayromeo[.]com|grindr[.]com|scruff[.]com|recon[.]com)(:[0-9]+)?([/?#]|$)''
        or website ~* ''^(https?://)?(www[.])?(bit[.]ly|t[.]co|tinyurl[.]com|goo[.]gl|ow[.]ly|buff[.]ly|fb[.]me|lnkd[.]in|shorturl[.]at|rebrand[.]ly|cutt[.]ly)/'' then interval ''0 minutes'' else interval ''5 minutes'' end
      from batch where nullif(website,'''') is not null or social<>''{}''::jsonb
        or (domain is not null and public.contact_social_platform(domain) is not null)
      on conflict do nothing returning 1
    ) select (select id from batch order by id desc limit 1),(select count(*) from batch),(select count(*) from queued)',
      spec.id_column,spec.website_column,spec.social_column,case when spec.domain_column is null then 'null::text' else quote_ident(spec.domain_column) end,
      spec.entity_table,spec.id_column,spec.id_column,spec.entity_table,spec.website_column,spec.social_column)
      into last_seen,scanned,inserted using spec.last_id,least(greatest(p_limit,1),5000);
    update public.contact_url_backfill set last_id=coalesce(last_seen,last_id),completed=scanned<least(greatest(p_limit,1),5000) where entity_table=spec.entity_table;
    total := total+inserted;
  end loop;
  return total;
end;
$$;
