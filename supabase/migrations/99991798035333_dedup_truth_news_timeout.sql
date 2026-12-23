-- dedup_truth_news: stop failing on statement timeout (6 of the last 7 runs).
--
-- The daily news dedup sweep (cron dedup_truth_news ->
-- run_dedup_truth_sweep_all(null, array['news'])) died at ~90 s every day in
-- its candidate query, which self-joined every live article (68,551, with
-- 149 MB of body text) and computed dedup_despace(title) for all of them.
--
-- A news duplicate is the same source, the same publication day and the same
-- despaced title. So a new pair can only appear in a (source, day) group that
-- has just received an article. The query now:
--   1. takes the (source, day) groups that got an article in the last 14 days;
--   2. computes the title key only for those groups' articles, read through a
--      new covering index on (source_id, published_at) include (title);
--   3. compares bodies and canonical URLs only for key-matched pairs.
-- The match predicates are unchanged. Measured on prod (rolled back): 3.5 s
-- against > 90 s; it finds the same candidate pair; the index builds in ~7 s.
--
-- 14 days covers the week this job was failing, and up to two weeks of missed
-- runs from here. Not covered: two OLD articles that become identical without
-- a new article arriving (their bodies or titles rewritten later). The 17 real
-- duplicates ever found were all caught by same-day ingestion.
--
-- Rollback: restore the previous news block (kept below as $old$) and drop the
-- index.

create index if not exists news_articles_source_published_live_idx
  on public.news_articles (source_id, published_at) include (title)
  where duplicate_of_id is null;

do $patch$
declare
  v_src text;
  a1 constant text := $old$  when 'news' then $q$
    with live as (
      select id, title, canonical_url, content,
             source_id, published_at::date pday, public.dedup_despace(title) dsp,
             quality_score::numeric q, is_featured::boolean f, created_at::timestamptz c
      from public.news_articles
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
           true is_auto, 0.99::numeric conf, 'same_source_identical_body' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b
      on a.source_id = b.source_id and a.pday = b.pday and a.id < b.id and a.dsp = b.dsp
     and ( (a.content is not null and length(a.content) >= 32 and a.content = b.content)
        or (a.canonical_url is not null and a.canonical_url <> '' and a.canonical_url = b.canonical_url) )
    where length(a.dsp) >= 6
    limit 800 $q$
$old$;
  b1 constant text := $new$  when 'news' then $q$
    with recent as (
      select distinct source_id, published_at::date pday
      from public.news_articles
      where duplicate_of_id is null and created_at > now() - interval '14 days'),
    keys as (
      select n.id, n.source_id, n.published_at::date pday, public.dedup_despace(n.title) dsp
      from recent r
      join public.news_articles n
        on n.source_id = r.source_id
       and n.published_at >= r.pday::timestamptz and n.published_at < (r.pday + 1)::timestamptz
      where n.duplicate_of_id is null),
    pairs as (
      select a.id a_id, b.id b_id
      from keys a join keys b
        on a.source_id = b.source_id and a.pday = b.pday and a.id < b.id and a.dsp = b.dsp
      where length(a.dsp) >= 6)
    select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
           true is_auto, 0.99::numeric conf, 'same_source_identical_body' reason,
           null::double precision dm,
           a.quality_score::numeric aq, a.is_featured::boolean af, a.created_at::timestamptz ac,
           b.quality_score::numeric bq, b.is_featured::boolean bf, b.created_at::timestamptz bc
    from pairs p
    join public.news_articles a on a.id = p.a_id
    join public.news_articles b on b.id = p.b_id
    where (a.content is not null and length(a.content) >= 32 and a.content = b.content)
       or (a.canonical_url is not null and a.canonical_url <> '' and a.canonical_url = b.canonical_url)
    limit 800 $q$
$new$;
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure) into v_src;
  if position('join public.news_articles a on a.id = p.a_id' in v_src) > 0 then
    raise notice 'run_dedup_truth_sweep news block already rewritten; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'run_dedup_truth_sweep: news anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

do $verify$
begin
  if position('join public.news_articles a on a.id = p.a_id' in (select prosrc from pg_proc
       where oid = 'api_private.run_dedup_truth_sweep(text,text,integer)'::regprocedure)) = 0 then
    raise exception 'run_dedup_truth_sweep news block was not rewritten';
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public'
                  and indexname = 'news_articles_source_published_live_idx') then
    raise exception 'news_articles_source_published_live_idx missing';
  end if;
end
$verify$;
