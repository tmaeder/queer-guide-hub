-- Keep social URLs out of website/domain fields, including imports. Resolve
-- redirects asynchronously so saving content never depends on an external host.
create or replace function public.contact_social_platform(p_url text)
returns text language plpgsql immutable set search_path = pg_catalog as $$
declare
  url_host text := substring(lower(btrim(p_url)) from '^(?:https?://)?([^/?#:@[:space:]]+)(?::[0-9]+)?(?:[/?#]|$)');
  platform_key text;
begin
  if url_host is null then return null; end if;
  if url_host in ('l.facebook.com','lm.facebook.com') and p_url ~* '/l[.]php([?#]|$)' then return null; end if;
  select platform into platform_key from (values
    ('instagram','instagram.com'), ('facebook','facebook.com'), ('facebook','fb.com'),
    ('twitter','twitter.com'), ('twitter','x.com'), ('tiktok','tiktok.com'),
    ('youtube','youtube.com'), ('youtube','youtu.be'), ('threads','threads.net'),
    ('threads','threads.com'), ('bluesky','bsky.app'), ('linkedin','linkedin.com'),
    ('telegram','t.me'), ('telegram','telegram.me'), ('github','github.com'),
    ('reddit','reddit.com'), ('twitch','twitch.tv'), ('spotify','spotify.com'),
    ('soundcloud','soundcloud.com'), ('pinterest','pinterest.com'),
    ('snapchat','snapchat.com'), ('discord','discord.gg'), ('discord','discord.com'),
    ('medium','medium.com'), ('patreon','patreon.com'), ('kofi','ko-fi.com'),
    ('mastodon','mastodon.social'), ('onlyfans','onlyfans.com'), ('fansly','fansly.com'),
    ('fetlife','fetlife.com'), ('joyclub','joyclub.de'), ('joyclub','joyclub.com'),
    ('romeo','romeo.com'), ('romeo','planetromeo.com'), ('romeo','gayromeo.com'),
    ('grindr','grindr.com'), ('scruff','scruff.com'), ('recon','recon.com')
  ) hosts(platform,host)
  where url_host=host or right(url_host,length(host)+1)='.' || host
  limit 1;
  return platform_key;
end;
$$;

create or replace function public.contact_add_social(p_links jsonb, p_platform text, p_url text)
returns jsonb language plpgsql immutable set search_path = pg_catalog as $$
declare
  links jsonb := case when jsonb_typeof(p_links)='object' then p_links else '{}'::jsonb end;
  link text := case when btrim(p_url) ~* '^https?://' then btrim(p_url) else 'https://' || btrim(p_url) end;
  key text := p_platform;
  suffix integer := 2;
begin
  if exists(select 1 from jsonb_each_text(links) e where rtrim(e.value,'/')=rtrim(link,'/')) then return links; end if;
  while nullif(links->>key,'') is not null loop
    key := p_platform || '_' || suffix; suffix := suffix+1;
  end loop;
  return links || jsonb_build_object(key,link);
end;
$$;

create or replace function public.contact_website_to_social()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  row_data jsonb := to_jsonb(new);
  website text := row_data->>tg_argv[0];
  platform text := public.contact_social_platform(website);
  links jsonb;
begin
  if platform is not null then
    links := public.contact_add_social(row_data->tg_argv[1],platform,website);
    row_data := row_data || jsonb_build_object(tg_argv[0],null,tg_argv[1],links);
    if tg_nargs > 2 then row_data := row_data || jsonb_build_object(tg_argv[2],null); end if;
    if tg_table_name='venues' and platform='instagram' and nullif(row_data->>'instagram','') is null then
      row_data := row_data || jsonb_build_object('instagram',links->>'instagram');
    end if;
    new := jsonb_populate_record(new,row_data);
  elsif tg_nargs > 2 and public.contact_social_platform(row_data->>tg_argv[2]) is not null then
    -- Clear a stale social domain even when the website was already removed.
    new := jsonb_populate_record(new,jsonb_build_object(tg_argv[2],public.extract_website_domain(website)));
  end if;
  return new;
end;
$$;

create table public.contact_url_jobs (
  entity_table text not null check(entity_table in ('organizations','venues','events','personalities','marketplace_listings','queer_villages','geo_village_profiles')),
  entity_id uuid not null,
  generation uuid not null default gen_random_uuid(),
  website_column text not null,
  social_column text not null,
  website text,
  social jsonb not null default '{}'::jsonb,
  next_attempt_at timestamptz not null default now(),
  attempts integer not null default 0,
  completed_at timestamptz,
  last_error text,
  primary key(entity_table,entity_id)
);
alter table public.contact_url_jobs enable row level security;
revoke all on public.contact_url_jobs from anon,authenticated;
grant all on public.contact_url_jobs to service_role;
create index contact_url_jobs_due on public.contact_url_jobs(next_attempt_at);

create table public.contact_url_backfill (
  entity_table text primary key,
  id_column text not null,
  website_column text not null,
  social_column text not null,
  domain_column text,
  last_id uuid,
  completed boolean not null default false
);
alter table public.contact_url_backfill enable row level security;
revoke all on public.contact_url_backfill from anon,authenticated;
grant all on public.contact_url_backfill to service_role;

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
      select %L,id,%L,%L,website,social,now()+case when public.contact_social_platform(website) is not null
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
revoke all on function public.seed_contact_url_jobs(integer) from public,anon,authenticated;
grant execute on function public.seed_contact_url_jobs(integer) to service_role;

create or replace function public.contact_enqueue_urls()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare row_data jsonb := to_jsonb(new);
begin
  if current_setting('app.contact_url_normalizing',true)='on' then return new; end if;
  if tg_op='UPDATE' and row_data->tg_argv[0] is not distinct from to_jsonb(old)->tg_argv[0]
    and row_data->tg_argv[1] is not distinct from to_jsonb(old)->tg_argv[1] then return new; end if;
  insert into public.contact_url_jobs(entity_table,entity_id,website_column,social_column,website,social)
  values(tg_table_name,(row_data->>case when tg_table_name='geo_village_profiles' then 'place_id' else 'id' end)::uuid,tg_argv[0],tg_argv[1],row_data->>tg_argv[0],coalesce(row_data->tg_argv[1],'{}'::jsonb))
  on conflict(entity_table,entity_id) do update set
    generation=gen_random_uuid(),website=excluded.website,social=excluded.social,
    next_attempt_at=now(),attempts=0,completed_at=null,last_error=null;
  return new;
end;
$$;
revoke all on function public.contact_enqueue_urls() from public,anon,authenticated;

create or replace function public.claim_contact_url_jobs(p_limit integer default 100)
returns setof public.contact_url_jobs language sql security definer set search_path = pg_catalog, public as $$
  update public.contact_url_jobs j set next_attempt_at=now()+interval '3 minutes',attempts=j.attempts+1
  from (select entity_table,entity_id from public.contact_url_jobs where next_attempt_at<=now()
    order by next_attempt_at limit least(greatest(p_limit,1),500) for update skip locked) picked
  where j.entity_table=picked.entity_table and j.entity_id=picked.entity_id returning j.*;
$$;
revoke all on function public.claim_contact_url_jobs(integer) from public,anon,authenticated;
grant execute on function public.claim_contact_url_jobs(integer) to service_role;

create or replace function public.finish_contact_url_job(p_table text,p_id uuid,p_generation uuid,p_website text,p_social jsonb,p_error text default null)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare job public.contact_url_jobs; current_row jsonb; id_column text := case when p_table='geo_village_profiles' then 'place_id' else 'id' end;
begin
  if p_table not in ('organizations','venues','events','personalities','marketplace_listings','queer_villages','geo_village_profiles') then raise exception 'Invalid entity'; end if;
  -- Lock entity before queue, matching the order used by ordinary saves.
  execute format('select to_jsonb(e) from public.%I e where %I=$1 for update',p_table,id_column) into current_row using p_id;
  select * into job from public.contact_url_jobs where entity_table=p_table and entity_id=p_id for update;
  if not found or job.generation<>p_generation then return false; end if;
  if current_row is null then
    delete from public.contact_url_jobs where entity_table=p_table and entity_id=p_id; return false;
  end if;
  if current_row->>job.website_column is distinct from job.website or coalesce(current_row->job.social_column,'{}'::jsonb) is distinct from job.social then return false; end if;
  perform set_config('app.contact_url_normalizing','on',true);
  if p_website is distinct from job.website or p_social is distinct from job.social
    or public.contact_social_platform(p_website) is not null
    or public.contact_social_platform(current_row->>'website_domain') is not null then
    execute format('update public.%I e set %I=$1,%I=$2 where %I=$3 returning to_jsonb(e)',p_table,job.website_column,job.social_column,id_column) into current_row using p_website,p_social,p_id;
  end if;
  perform set_config('app.contact_url_normalizing','off',true);
  update public.contact_url_jobs set
    website=current_row->>job.website_column,social=coalesce(current_row->job.social_column,'{}'::jsonb),
    completed_at=case when p_error is null then now() else completed_at end,
    next_attempt_at=now()+case when p_error is null then interval '30 days' else interval '1 day' end,
    last_error=left(p_error,500)
  where entity_table=p_table and entity_id=p_id;
  return true;
end;
$$;

insert into public.admin_automations(slug,name,description,"trigger",conditions,action,enabled,managed_by,schedule)
values('contact_url_normalizer','Resolve contact URLs','Resolves website and social redirects, short links and tracking URLs; retries unavailable targets without deleting links.',
  '{"type":"schedule"}','[]',jsonb_build_object('type','cron','jobname','contact_url_normalizer','schedule','* * * * *','command',$cmd$
    select public.automation_http_post(
      url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/contact-url-normalizer',
      headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',
        (select decrypted_secret from vault.decrypted_secrets where name='internal_invoke_secret')),
      body:='{"batch_size":200}'::jsonb,timeout_milliseconds:=120000
    ) where exists(select 1 from public.contact_url_jobs where next_attempt_at<=now())
      or exists(select 1 from public.contact_url_backfill where not completed);
  $cmd$),true,'system','* * * * *');
revoke all on function public.finish_contact_url_job(text,uuid,uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.finish_contact_url_job(text,uuid,uuid,text,jsonb,text) to service_role;

do $$
declare spec record; domain_arg text;
begin
  for spec in select * from (values
    ('organizations','website','social','website_domain'),('venues','website','social_links','website_domain'),
    ('events','website','social_links',null),('personalities','website_url','social_links',null),
    ('marketplace_listings','website','social_media',null),('queer_villages','website','social_links',null),
    ('geo_village_profiles','website','social_links',null)
  ) s(tbl,web,social,domain) loop
    domain_arg := case when spec.domain is null then '' else ',' || quote_literal(spec.domain) end;
    execute format('create trigger a0_contact_website_social before insert or update of %I,%I%s on public.%I for each row execute function public.contact_website_to_social(%L,%L%s)',
      spec.web,spec.social,case when spec.domain is null then '' else ',' || quote_ident(spec.domain) end,spec.tbl,spec.web,spec.social,domain_arg);
    execute format('create trigger contact_url_enqueue after insert or update of %I,%I on public.%I for each row execute function public.contact_enqueue_urls(%L,%L)',spec.web,spec.social,spec.tbl,spec.web,spec.social);
    insert into public.contact_url_backfill(entity_table,id_column,website_column,social_column,domain_column)
    values(spec.tbl,case when spec.tbl='geo_village_profiles' then 'place_id' else 'id' end,spec.web,spec.social,spec.domain);
  end loop;
end;
$$;

select public.seed_contact_url_jobs(50);

select cron.schedule(slug,schedule,public.admin_automation_effective_command(slug,action->>'command'))
from public.admin_automations where slug='contact_url_normalizer';
