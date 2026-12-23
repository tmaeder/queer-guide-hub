-- observance_news_link: check recent articles daily instead of 400 days,
-- then drop the SET prefix.
--
-- The daily job (06:45 UTC) re-matched every news article of the last 400
-- days (~50.8k) against all 13 published observances' term regexes:
-- p50 273 s, max 300 s (its cap), 2 timeouts on 2026-12-19..23. An
-- article's links only change when the article is new, when an observance's
-- terms change, or when the qualification rule changes.
--
-- The cron now passes p_since = now() - 14 days: 11.2 s on 2026-12-23
-- (2,020 articles). Because ~1% of new articles arrive more than 14 days
-- after their published_at (55 of 5,485 in 30 days), the candidate filter
-- also admits articles CREATED since p_since. The demotion step keeps its
-- published_at window.
--
-- After editing an observance's match_terms or the qualification rule, run
-- the full pass by hand: select public.run_observance_news_link();
--
-- news_articles had no created_at index, so the OR forced a wider scan (38 s
-- in a dry run); news_articles_created_active_idx lets the planner BitmapOr
-- it with idx_news_articles_active (hypopg).
--
-- Patched in place from pg_get_functiondef; the anchor must match once.

create index if not exists news_articles_created_active_idx
  on public.news_articles (created_at)
  where duplicate_of_id is null;

do $patch$
declare
  v_src text;
  a1 constant text := E'      and (p_since is null or n.published_at >= p_since)\n  )\n  select c.*,';
  b1 constant text := E'      and (p_since is null or n.published_at >= p_since or n.created_at >= p_since)\n  )\n  select c.*,';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker checks must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.run_observance_news_link(text,timestamp with time zone)'::regprocedure) into v_src;
  if position('or n.created_at >= p_since' in v_src) > 0 then
    raise notice 'run_observance_news_link already patched; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'run_observance_news_link: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{command}',
         to_jsonb('SELECT public.run_observance_news_link(null, now() - interval ''14 days'');'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'observance_news_link'
   and action ? 'command';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'observance_news_link';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid,
      command => 'SELECT public.run_observance_news_link(null, now() - interval ''14 days'');');
  end if;
end
$apply$;

do $verify$
begin
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'news_articles_created_active_idx') then
    raise exception 'news_articles_created_active_idx missing';
  end if;
  if position('or n.created_at >= p_since'
              in (select prosrc from pg_proc
                   where oid = 'public.run_observance_news_link(text,timestamp with time zone)'::regprocedure)) = 0 then
    raise exception 'run_observance_news_link was not patched';
  end if;
  if exists (select 1 from cron.job where jobname = 'observance_news_link' and command ~* '^\s*set\s') then
    raise exception 'observance_news_link is still SET-prefixed';
  end if;
end
$verify$;
