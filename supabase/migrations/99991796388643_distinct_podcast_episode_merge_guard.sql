-- Show-level titles do not establish episode identity. Protect every writer,
-- including merge routines whose related-row changes must roll back on failure.
create or replace function api_private.guard_news_podcast_episode_merge()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  target public.news_articles%rowtype;
  episode_url text;
  target_episode_url text;
  audio_asset text;
  target_audio_asset text;
begin
  if new.duplicate_of_id is null or new.media_type is distinct from 'podcast' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.duplicate_of_id is not distinct from old.duplicate_of_id then
    return new;
  end if;

  select * into target from public.news_articles where id = new.duplicate_of_id;
  if not found or target.media_type is distinct from 'podcast' then
    return new;
  end if;

  episode_url := nullif(rtrim(regexp_replace(btrim(new.url), '#.*$', ''), '/'), '');
  target_episode_url := nullif(rtrim(regexp_replace(btrim(target.url), '#.*$', ''), '/'), '');
  audio_asset := nullif(regexp_replace(btrim(new.audio_url), '[?#].*$', ''), '');
  target_audio_asset := nullif(regexp_replace(btrim(target.audio_url), '[?#].*$', ''), '');

  if episode_url <> target_episode_url and audio_asset <> target_audio_asset then
    raise exception using
      errcode = '23514',
      message = 'Distinct podcast episodes cannot be merged',
      detail = 'Both publisher episode URLs and audio assets differ.';
  end if;
  return new;
end;
$function$;

revoke all on function api_private.guard_news_podcast_episode_merge() from public;

drop trigger if exists trg_news_podcast_episode_merge_guard on public.news_articles;
create trigger trg_news_podcast_episode_merge_guard
before insert or update of duplicate_of_id on public.news_articles
for each row execute function api_private.guard_news_podcast_episode_merge();

do $verify$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.news_articles'::regclass
      and tgname = 'trg_news_podcast_episode_merge_guard'
      and tgenabled = 'O'
      and tgfoid = 'api_private.guard_news_podcast_episode_merge()'::regprocedure
  ) then
    raise exception 'Podcast episode merge guard was not installed';
  end if;
end;
$verify$;
