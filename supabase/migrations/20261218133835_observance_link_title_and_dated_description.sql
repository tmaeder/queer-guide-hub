-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261218133835 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Observance links: a title that names the day, or a dated description that
-- names it, is enough. Owner decision 2026-12-18.
--
-- Until now both linkers linked only when the TITLE named the observance AND
-- the item fell inside the observance window. Everything else went to
-- observance-review, which has had zero human decisions ever: 482 open rows on
-- 2026-12-18, 447 of them news. This widens the auto-link rule to:
--
--   a) title names it and the date is in the window (the old rule, unchanged,
--      including an event whose source is tied to the observance);
--   b) title names it, outside the window, as a real title match (never the
--      'source:' arm: a December event from a Pride-tied source is not Pride
--      Month);
--   c) description names it and the date is in the window.
--
-- Arms b) and c) refuse a term preceded by a qualifier, because the match is
-- a substring: "Disability Pride Month", "Black Pride Month", "African Pride
-- Month", "Nonbinary Pride Month" and "a mini Pride Month" all matched Pride
-- Month. Measured over the 332 rows this decision covers, the guard catches
-- exactly those 5 and nothing else.
--
-- The same predicate drives the insert and the nightly demotion, so a link
-- made by one is never undone by the other.
--
-- Hand-read before applying: all 332 rows (122 + 5 title, 191 + 14 dated
-- description). Rejected (16): the 5 above, plus 11 where the day is only a
-- timestamp or a plug ("new PRIDE MONTH merch", "through Pride Month
-- STI-free", a Drag Race recap, a podcast linked twice to Coming Out Day and
-- History Month...). A rejected row is a tombstone: the linkers' upsert only
-- touches rows in review. Left in review (4): the excerpt does not show the
-- match, and all four are older than the linkers' 400-day scan, so nothing
-- re-proposes or links them.
set local lock_timeout = '5s';

create or replace function public.observance_term_qualified(p_text text, p_term text)
returns boolean language sql immutable set search_path = '' as $fn$
  select coalesce(p_text ~* (
    '\m(disability|disabled|black|african|asian|latin[aeox]*|indigenous|trans|transgender|nonbinary|non-binary|mini|autistic|deaf|neurodivergent)\M[[:space:]-]+'
    || regexp_replace(p_term, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g')), false)
$fn$;

create or replace function public.observance_link_qualifies(
  p_title text, p_desc text, p_title_term text, p_desc_term text, p_date_sig boolean)
returns boolean language sql immutable set search_path = '' as $fn$
  select (p_title_term is not null and coalesce(p_date_sig, false))
      or (p_title_term is not null and p_title_term not like 'source:%'
          and not public.observance_term_qualified(p_title, p_title_term))
      or (p_desc_term is not null and coalesce(p_date_sig, false)
          and not public.observance_term_qualified(p_desc, p_desc_term))
$fn$;

-- Patch both linkers by exact-once replacement on the live body.
do $patch$
declare
  v_old_case constant text := $o$case when v_mode = 'full' and s.title_term is not null and s.date_sig then 'linked' else 'review' end$o$;
  v_old_demote constant text := $o$and s.title_term is not null and s.date_sig);$o$;
  v_fn text; v_def text; v_text_old text; v_text_new text; v_term text;
  v_pair record;
begin
  for v_pair in
    select * from (values
      ('public.run_observance_news_link(text,timestamp with time zone)',
       $o$as excerpt_term,$o$,
       $n$as excerpt_term, n.title as link_title, coalesce(n.excerpt, '') as link_desc,$n$,
       's.excerpt_term'),
      ('public.run_observance_link(text,timestamp with time zone)',
       $o$as desc_term,$o$,
       $n$as desc_term, e.title as link_title, coalesce(e.description, '') as link_desc,$n$,
       's.desc_term')
    ) x(fn, text_old, text_new, term)
  loop
    v_def := pg_get_functiondef(v_pair.fn::regprocedure);
    if position('observance_link_qualifies' in v_def) > 0 then
      continue; -- already applied
    end if;
    if (length(v_def) - length(replace(v_def, v_pair.text_old, ''))) / length(v_pair.text_old) <> 1
       or (length(v_def) - length(replace(v_def, v_old_case, ''))) / length(v_old_case) <> 1
       or (length(v_def) - length(replace(v_def, v_old_demote, ''))) / length(v_old_demote) <> 1 then
      raise exception '%: expected exactly one of each patch anchor', v_pair.fn;
    end if;
    v_def := replace(v_def, v_pair.text_old, v_pair.text_new);
    v_def := replace(v_def, v_old_case,
      format($f$case when v_mode = 'full' and public.observance_link_qualifies(s.link_title, s.link_desc, s.title_term, %s, s.date_sig) then 'linked' else 'review' end$f$, v_pair.term));
    v_def := replace(v_def, v_old_demote,
      format($f$and public.observance_link_qualifies(s.link_title, s.link_desc, s.title_term, %s, s.date_sig));$f$, v_pair.term));
    execute v_def;
  end loop;
end $patch$;

-- One-off backfill of the open queue.
do $backfill$
declare
  -- Hand-read: the day is only a timestamp or a plug, not the subject.
  v_incidental constant uuid[] := array[
    '6b8d3151-06a4-4fc7-811a-9d8d026f49f8', -- "new PRIDE MONTH merch"
    'fe836bde-7037-4d01-9b31-66ee0da03a8d', -- "new PRIDE MONTH merch"
    '9644209f-43d8-4461-a205-1ad5e01b3216', -- "through Pride Month STI-free"
    '12f32428-bad6-4884-bedf-156dd0f13a32', -- photo claim "recirculated during Pride Month"
    '8bedb8d0-ab72-43d3-bacc-414f71a6a91c', -- Drag Race recap "ending this Pride month"
    '4aacec84-99c1-4da6-a838-c399d5d7a829', -- podcast plug
    'eb68436f-696b-46d2-a2e2-3d9c617f5aaa', -- podcast plug
    'd5d0b257-9488-4e4d-9b00-4098b93a4c4a', -- Last Call Killer podcast, Coming Out Day
    'f3f36f40-0c33-443b-b832-d3aaa82c7015', -- the same podcast, History Month
    'a5829b40-a99c-42c4-a8ad-92b6abf41a1a', -- generic breakfast show episode
    'c890ab35-6be0-4f3b-a346-f3cf9c7dc91c'  -- "The Oscars Slapped"
  ]::uuid[];
  -- Excerpt does not show the match; older than the 400-day scan, so stable.
  v_leave constant uuid[] := array[
    'd3253db5-ec88-4aba-9da5-d5c62f941d2c',
    'fdec6256-999a-4756-8c4b-dc02d0988ee4',
    'c559b078-4396-4dc8-b435-4647db9e276f',
    '394e3991-46c4-46f1-83aa-e2d1fad949db'
  ]::uuid[];
  v_tag constant jsonb := '{"resolved_by": "migration:99991797600803"}';
begin
  update public.news_observances nx
     set status = 'rejected', updated_at = now(),
         evidence = nx.evidence || v_tag || '{"reason": "qualified term: a different observance"}'
    from public.news_articles n
   where n.id = nx.article_id and nx.status = 'review' and nx.evidence->>'title_term' is not null
     and not coalesce((nx.evidence->>'date_signal')::boolean, false)
     and public.observance_term_qualified(n.title, nx.evidence->>'title_term');

  update public.news_observances
     set status = 'rejected', updated_at = now(),
         evidence = evidence || v_tag || '{"reason": "incidental mention"}'
   where id = any(v_incidental) and status = 'review';

  update public.news_observances nx
     set status = 'linked', updated_at = now(), evidence = nx.evidence || v_tag
    from public.news_articles n
   where n.id = nx.article_id and nx.status = 'review' and nx.method = 'auto'
     and not (nx.id = any(v_leave))
     and public.observance_link_qualifies(n.title, coalesce(n.excerpt, ''),
           nx.evidence->>'title_term', nx.evidence->>'desc_term',
           coalesce((nx.evidence->>'date_signal')::boolean, false));

  update public.event_observances eo
     set status = 'linked', updated_at = now(), evidence = eo.evidence || v_tag
    from public.events e
   where e.id = eo.event_id and eo.status = 'review' and eo.method = 'auto'
     and public.observance_link_qualifies(e.title, coalesce(e.description, ''),
           eo.evidence->>'title_term', eo.evidence->>'desc_term',
           coalesce((eo.evidence->>'date_signal')::boolean, false));
end $backfill$;

do $verify$
declare v_bad int;
begin
  -- P1 both linkers call the shared predicate twice (insert and demotion).
  if (select count(*) from unnest(array[
        'public.run_observance_news_link(text,timestamp with time zone)',
        'public.run_observance_link(text,timestamp with time zone)']) f
      where (length(pg_get_functiondef(f::regprocedure))
             - length(replace(pg_get_functiondef(f::regprocedure), 'observance_link_qualifies(', '')))
            / length('observance_link_qualifies(') <> 2) > 0 then
    raise exception 'P1: a linker does not use observance_link_qualifies in both insert and demotion';
  end if;

  -- P2 the predicate's own behaviour.
  if not public.observance_link_qualifies('Pride Month Trivia Questions', '', 'Pride Month', null, false)
     or public.observance_link_qualifies('Happy Disability Pride Month 2026', '', 'Pride Month', null, false)
     or public.observance_link_qualifies('Midsummer party', '', 'source:x', null, false)
     or not public.observance_link_qualifies('Midsummer party', '', 'source:x', null, true)
     or public.observance_link_qualifies('Weekly news', 'during Pride Month', null, 'Pride Month', false)
     or not public.observance_link_qualifies('Weekly news', 'during Pride Month', null, 'Pride Month', true) then
    raise exception 'P2: observance_link_qualifies does not implement the rule';
  end if;

  -- P3 nothing that qualifies is still waiting in review, apart from the four left on purpose.
  select count(*) into v_bad from public.news_observances nx join public.news_articles n on n.id = nx.article_id
   where nx.status = 'review' and nx.method = 'auto'
     and nx.id <> all(array['d3253db5-ec88-4aba-9da5-d5c62f941d2c','fdec6256-999a-4756-8c4b-dc02d0988ee4',
                            'c559b078-4396-4dc8-b435-4647db9e276f','394e3991-46c4-46f1-83aa-e2d1fad949db']::uuid[])
     and public.observance_link_qualifies(n.title, coalesce(n.excerpt, ''), nx.evidence->>'title_term',
           nx.evidence->>'desc_term', coalesce((nx.evidence->>'date_signal')::boolean, false));
  if v_bad <> 0 then raise exception 'P3: % qualifying news links still in review', v_bad; end if;
  select count(*) into v_bad from public.event_observances eo join public.events e on e.id = eo.event_id
   where eo.status = 'review' and eo.method = 'auto'
     and public.observance_link_qualifies(e.title, coalesce(e.description, ''), eo.evidence->>'title_term',
           eo.evidence->>'desc_term', coalesce((eo.evidence->>'date_signal')::boolean, false));
  if v_bad <> 0 then raise exception 'P3: % qualifying event links still in review', v_bad; end if;

  -- P4 nothing excluded was linked.
  if exists (select 1 from public.news_observances where status = 'linked' and id = any(array[
      '6b8d3151-06a4-4fc7-811a-9d8d026f49f8','fe836bde-7037-4d01-9b31-66ee0da03a8d','9644209f-43d8-4461-a205-1ad5e01b3216',
      '12f32428-bad6-4884-bedf-156dd0f13a32','8bedb8d0-ab72-43d3-bacc-414f71a6a91c','4aacec84-99c1-4da6-a838-c399d5d7a829',
      'eb68436f-696b-46d2-a2e2-3d9c617f5aaa','d5d0b257-9488-4e4d-9b00-4098b93a4c4a','f3f36f40-0c33-443b-b832-d3aaa82c7015',
      'a5829b40-a99c-42c4-a8ad-92b6abf41a1a','c890ab35-6be0-4f3b-a346-f3cf9c7dc91c']::uuid[])) then
    raise exception 'P4: an excluded incidental mention is linked';
  end if;
  if exists (select 1 from public.news_observances nx join public.news_articles n on n.id = nx.article_id
              where nx.status = 'linked' and nx.evidence->>'title_term' is not null
                and not coalesce((nx.evidence->>'date_signal')::boolean, false)
                and public.observance_term_qualified(n.title, nx.evidence->>'title_term')) then
    raise exception 'P4: a qualified title (a different observance) is linked';
  end if;
end $verify$;
;
