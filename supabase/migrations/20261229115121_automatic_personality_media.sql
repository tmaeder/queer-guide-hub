-- Only newly eligible profiles enter this queue. Editing social links does not
-- enqueue a second search or put an editor's deleted selections back.
create table if not exists public.personality_media_queue (
  personality_id uuid primary key references public.personalities(id) on delete cascade,
  queued_at timestamptz not null default now(),
  next_attempt_at timestamptz default now(),
  attempts integer not null default 0,
  issues text[] not null default '{}'
);
alter table public.personality_media_queue enable row level security;
revoke all on public.personality_media_queue from public, anon, authenticated;
grant select,insert,update,delete on public.personality_media_queue to service_role;
create index if not exists personality_media_due on public.personality_media_queue(next_attempt_at)
  where next_attempt_at is not null;

create or replace function api_private.queue_personality_media() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility = 'public' and new.is_adult is not true
     and new.duplicate_of_id is null and new.wikidata_qid ~ '^Q[1-9][0-9]*$' then
    if tg_op = 'INSERT' or old.visibility is distinct from new.visibility
       or old.is_adult is true or old.duplicate_of_id is not null
       or old.wikidata_qid is distinct from new.wikidata_qid then
      insert into public.personality_media_queue (personality_id)
        values (new.id)
      on conflict (personality_id) do update set
        queued_at=now(), next_attempt_at=now(), attempts=0, issues='{}';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function api_private.queue_personality_media() from public, anon, authenticated;
drop trigger if exists queue_personality_media on public.personalities;
create trigger queue_personality_media after insert or update of visibility, wikidata_qid, duplicate_of_id, is_adult
  on public.personalities for each row execute function api_private.queue_personality_media();

-- Skip empty ticks in the shared job runner.
create or replace function public.job_body_personality_media() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select '{}'::jsonb where exists (
    select from public.personality_media_queue where next_attempt_at <= now()
  );
$$;
revoke all on function public.job_body_personality_media() from public, anon, authenticated;
grant execute on function public.job_body_personality_media() to service_role;

insert into public.admin_automations
  (name,slug,action,enabled,trigger,schedule,conditions,managed_by,description,auto_pause_threshold)
values (
  'Personality playlists and trailers','personality_media',
  jsonb_build_object('type','cron','jobname','personality_media',
    'command','select public.job_enqueue_automation(''personality_media'')',
    'job', jsonb_build_object('kind','invoke_function','function','personality-media',
      'body_fn','job_body_personality_media','body',jsonb_build_object('batch_limit',5),'timeout_ms',120000)),
  true,'{"type":"schedule"}'::jsonb,'7,22,37,52 * * * *','[]'::jsonb,'system',
  'Match new public profiles to artist and band playlists and credited movie trailers. Preserve existing links.',3
) on conflict (slug) do nothing;
do $$
begin
  if not exists (select from cron.job where jobname='personality_media') then
    perform cron.schedule('personality_media','7,22,37,52 * * * *',
      $command$select public.job_enqueue_automation('personality_media')$command$);
  end if;
end;
$$;

