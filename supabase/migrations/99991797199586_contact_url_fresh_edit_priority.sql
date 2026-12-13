-- Fresh edits must not wait behind the existing catalog URL backfill.
alter table public.contact_url_jobs add column priority smallint not null default 20 check(priority in (0,10,20));
create index contact_url_jobs_priority_due on public.contact_url_jobs(priority,next_attempt_at);

create or replace function public.contact_enqueue_urls()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare row_data jsonb := to_jsonb(new);
begin
  if current_setting('app.contact_url_normalizing',true)='on' then return new; end if;
  if tg_op='UPDATE' and row_data->tg_argv[0] is not distinct from to_jsonb(old)->tg_argv[0]
    and row_data->tg_argv[1] is not distinct from to_jsonb(old)->tg_argv[1] then return new; end if;
  insert into public.contact_url_jobs(entity_table,entity_id,website_column,social_column,website,social,priority)
  values(tg_table_name,(row_data->>case when tg_table_name='geo_village_profiles' then 'place_id' else 'id' end)::uuid,tg_argv[0],tg_argv[1],row_data->>tg_argv[0],coalesce(row_data->tg_argv[1],'{}'::jsonb),0)
  on conflict(entity_table,entity_id) do update set
    generation=gen_random_uuid(),website=excluded.website,social=excluded.social,
    priority=0,next_attempt_at=now(),attempts=0,completed_at=null,last_error=null;
  return new;
end;
$$;

create or replace function public.claim_contact_url_jobs(p_limit integer default 100)
returns setof public.contact_url_jobs language sql security definer set search_path = pg_catalog, public as $$
  update public.contact_url_jobs j set next_attempt_at=now()+interval '3 minutes',attempts=j.attempts+1
  from (select entity_table,entity_id from public.contact_url_jobs where next_attempt_at<=now()
    order by priority,next_attempt_at limit least(greatest(p_limit,1),500) for update skip locked) picked
  where j.entity_table=picked.entity_table and j.entity_id=picked.entity_id returning j.*;
$$;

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
  update public.contact_url_jobs set priority=20,
    website=current_row->>job.website_column,social=coalesce(current_row->job.social_column,'{}'::jsonb),
    completed_at=case when p_error is null then now() else completed_at end,
    next_attempt_at=now()+case when p_error is null then interval '30 days' else interval '1 day' end,
    last_error=left(p_error,500)
  where entity_table=p_table and entity_id=p_id;
  return true;
end;
$$;


update public.contact_url_jobs set priority=10 where website ~* '^(https?://)?([a-z0-9-]+[.])*(instagram[.]com|facebook[.]com|fb[.]com|twitter[.]com|x[.]com|tiktok[.]com|youtube[.]com|youtu[.]be|threads[.]net|threads[.]com|bsky[.]app|linkedin[.]com|t[.]me|telegram[.]me|github[.]com|reddit[.]com|twitch[.]tv|spotify[.]com|soundcloud[.]com|pinterest[.]com|snapchat[.]com|discord[.]gg|discord[.]com|medium[.]com|patreon[.]com|ko-fi[.]com|mastodon[.]social|onlyfans[.]com|fansly[.]com|fetlife[.]com|joyclub[.]de|joyclub[.]com|romeo[.]com|planetromeo[.]com|gayromeo[.]com|grindr[.]com|scruff[.]com|recon[.]com|bit[.]ly|t[.]co|tinyurl[.]com|goo[.]gl|ow[.]ly|buff[.]ly|fb[.]me|lnkd[.]in|shorturl[.]at|rebrand[.]ly|cutt[.]ly)(:[0-9]+)?([/?#]|$)';
