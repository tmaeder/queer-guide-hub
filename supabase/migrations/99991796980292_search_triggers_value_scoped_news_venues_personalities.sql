-- Value-scope the news, venue and personality search triggers.
--
-- trg_search_documents_news / _venue / _personality fired AFTER every UPDATE,
-- so every write enqueued a reindex whether or not it changed anything search
-- reads. The DB-load audit (docs/audits/2026-12-db-load-sync, section C)
-- estimates only ~26% of news, ~16% of venue and ~68% of personality firings
-- change a search-read column, and puts the avoidable reindexes at roughly
-- 3,000-4,000 DB-seconds/day, 40-50% of search_reindex_drain's daily cost, on
-- a 2-core instance that is CPU-starved.
--
-- Same pattern as 99991791966722 (organizations) and 99991792259936 (events):
-- unconditional _ins / _del, and an _upd with UPDATE OF <columns> AND a WHEN
-- that compares values. UPDATE OF alone does nothing here: it fires on the
-- columns NAMED in the statement, not on values that changed.
--
-- The compared columns are the ones each indexer reads, derived from the live
-- search_documents_index_* bodies (comments stripped):
--   news           alias n
--   venues         aliases v and v2 (v2 is the same-name/city self-join that
--                  feeds lgbtq_score, so data_source on this row matters)
--   personalities  alias p
-- plus safety_gated on venues, because set_search_document_safety_gated()
-- re-reads it only when a search row is written; without it a criminalization
-- change would leave a venue visible to anonymous search (the hole
-- 99991792259936 closed for organizations). News and personalities are not
-- mirrored there. P1 below derives that list from the function itself.
--
-- Known and unchanged: indexers also read other tables (unified_tags,
-- tag_aliases, tag_assignments_norm for personality tags; other venues rows
-- for lgbtq_score). Writes to those never went through these triggers.
--
-- The swap takes ACCESS EXCLUSIVE on three hot tables, so it runs under a 2 s
-- lock_timeout with retries instead of queueing every reader behind it.
--
-- Rollback: one migration recreating AFTER INSERT OR DELETE OR UPDATE triggers
-- named trg_search_documents_news / _venue / _personality.
-- scripts/data-quality/clean-news-tags.mjs now disables
-- trg_search_documents_news_upd.

do $swap$
declare
  v_attempt int := 0;
  v_max     int := 20;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';

      -- news_articles
      drop trigger if exists trg_search_documents_news on public.news_articles;
      drop trigger if exists trg_search_documents_news_ins on public.news_articles;
      drop trigger if exists trg_search_documents_news_del on public.news_articles;
      drop trigger if exists trg_search_documents_news_upd on public.news_articles;
      create trigger trg_search_documents_news_ins
        after insert on public.news_articles
        for each row execute function search_documents_sync('news');
      create trigger trg_search_documents_news_del
        after delete on public.news_articles
        for each row execute function search_documents_sync('news');
      create trigger trg_search_documents_news_upd
        after update of
          archived_at, category, category_canonical, duplicate_of_id, excerpt,
          image_url, is_featured, published_at, quality_score, quality_status,
          slug, tags, title, title_i18n
        on public.news_articles
        for each row
        when (
             old.archived_at        is distinct from new.archived_at
          or old.category           is distinct from new.category
          or old.category_canonical is distinct from new.category_canonical
          or old.duplicate_of_id    is distinct from new.duplicate_of_id
          or old.excerpt            is distinct from new.excerpt
          or old.image_url          is distinct from new.image_url
          or old.is_featured        is distinct from new.is_featured
          or old.published_at       is distinct from new.published_at
          or old.quality_score      is distinct from new.quality_score
          or old.quality_status     is distinct from new.quality_status
          or old.slug               is distinct from new.slug
          or old.tags               is distinct from new.tags
          or old.title              is distinct from new.title
          or old.title_i18n         is distinct from new.title_i18n
        )
        execute function search_documents_sync('news');

      -- venues
      drop trigger if exists trg_search_documents_venue on public.venues;
      drop trigger if exists trg_search_documents_venue_ins on public.venues;
      drop trigger if exists trg_search_documents_venue_del on public.venues;
      drop trigger if exists trg_search_documents_venue_upd on public.venues;
      create trigger trg_search_documents_venue_ins
        after insert on public.venues
        for each row execute function search_documents_sync('venue');
      create trigger trg_search_documents_venue_del
        after delete on public.venues
        for each row execute function search_documents_sync('venue');
      create trigger trg_search_documents_venue_upd
        after update of
          accessibility_attributes, category, city, closed_at, content_language,
          country, data_source, description, description_i18n, duplicate_of_id,
          images, is_featured, latitude, logo_url, longitude, name, name_i18n,
          quality_score, review_status, slug, tags, target_groups, safety_gated
        on public.venues
        for each row
        when (
             old.accessibility_attributes is distinct from new.accessibility_attributes
          or old.category                 is distinct from new.category
          or old.city                     is distinct from new.city
          or old.closed_at                is distinct from new.closed_at
          or old.content_language         is distinct from new.content_language
          or old.country                  is distinct from new.country
          or old.data_source              is distinct from new.data_source
          or old.description              is distinct from new.description
          or old.description_i18n         is distinct from new.description_i18n
          or old.duplicate_of_id          is distinct from new.duplicate_of_id
          or old.images                   is distinct from new.images
          or old.is_featured              is distinct from new.is_featured
          or old.latitude                 is distinct from new.latitude
          or old.logo_url                 is distinct from new.logo_url
          or old.longitude                is distinct from new.longitude
          or old.name                     is distinct from new.name
          or old.name_i18n                is distinct from new.name_i18n
          or old.quality_score            is distinct from new.quality_score
          or old.review_status            is distinct from new.review_status
          or old.slug                     is distinct from new.slug
          or old.tags                     is distinct from new.tags
          or old.target_groups            is distinct from new.target_groups
          or old.safety_gated             is distinct from new.safety_gated
        )
        execute function search_documents_sync('venue');

      -- personalities
      drop trigger if exists trg_search_documents_personality on public.personalities;
      drop trigger if exists trg_search_documents_personality_ins on public.personalities;
      drop trigger if exists trg_search_documents_personality_del on public.personalities;
      drop trigger if exists trg_search_documents_personality_upd on public.personalities;
      create trigger trg_search_documents_personality_ins
        after insert on public.personalities
        for each row execute function search_documents_sync('personality');
      create trigger trg_search_documents_personality_del
        after delete on public.personalities
        for each row execute function search_documents_sync('personality');
      create trigger trg_search_documents_personality_upd
        after update of
          bio, description, description_i18n, duplicate_of_id, image_url,
          is_featured, is_living, lgbti_connection, name, name_i18n, nationality,
          profession, quality_score, roles, slug, tags, visibility
        on public.personalities
        for each row
        when (
             old.bio              is distinct from new.bio
          or old.description      is distinct from new.description
          or old.description_i18n is distinct from new.description_i18n
          or old.duplicate_of_id  is distinct from new.duplicate_of_id
          or old.image_url        is distinct from new.image_url
          or old.is_featured      is distinct from new.is_featured
          or old.is_living        is distinct from new.is_living
          or old.lgbti_connection is distinct from new.lgbti_connection
          or old.name             is distinct from new.name
          or old.name_i18n        is distinct from new.name_i18n
          or old.nationality      is distinct from new.nationality
          or old.profession       is distinct from new.profession
          or old.quality_score    is distinct from new.quality_score
          or old.roles            is distinct from new.roles
          or old.slug             is distinct from new.slug
          or old.tags             is distinct from new.tags
          or old.visibility       is distinct from new.visibility
        )
        execute function search_documents_sync('personality');

      raise notice 'search triggers swapped on attempt %', v_attempt;
      exit;
    exception when lock_not_available then
      if v_attempt >= v_max then
        raise exception 'could not take ACCESS EXCLUSIVE on news_articles/venues/personalities in % attempts — re-run the deploy; it succeeds once a drain run releases its lock.', v_max;
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$swap$;

do $verify$
declare
  v_tbl     text;
  v_fn      text;
  v_aliases text;
  v_def     text;
  v_missing text[];
  v_col     text;
  v_n       int;
  v_mirror  text[];
begin
  -- P1 (THE SAFETY INVARIANT). Every table mirrored by
  -- set_search_document_safety_gated() that has a value-scoped search trigger
  -- must name safety_gated in it. The list is read from the function.
  select array_agg(distinct m[1]) into v_mirror
    from (select regexp_replace(pg_get_functiondef(p.oid), '--[^' || chr(10) || ']*', '', 'g') as def
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname = 'set_search_document_safety_gated') d,
         regexp_matches(d.def, 'from\s+public\.([a-z_]+)', 'gi') m;
  if coalesce(cardinality(v_mirror), 0) < 5 then
    raise exception 'P1b failed: set_search_document_safety_gated() yielded only % tables — the safety check would pass vacuously', coalesce(cardinality(v_mirror), 0);
  end if;
  v_missing := '{}';
  foreach v_tbl in array v_mirror loop
    for v_def in
      select pg_get_triggerdef(t.oid)
        from pg_trigger t join pg_class c on c.oid = t.tgrelid
       where c.relname = v_tbl
         and c.relnamespace = 'public'::regnamespace
         and not t.tgisinternal
         and t.tgtype::int & 16 > 0
         and pg_get_triggerdef(t.oid) like '%search_documents_sync%'
         -- Scoped either way: by value (WHEN) or by column (UPDATE OF). A bare
         -- trigger fires on every write and is exempt by construction.
         and (position(' WHEN ' in pg_get_triggerdef(t.oid)) > 0
              or position(' UPDATE OF ' in pg_get_triggerdef(t.oid)) > 0)
    loop
      if position('safety_gated' in v_def) = 0 then
        v_missing := v_missing || v_tbl;
      end if;
    end loop;
  end loop;
  if cardinality(v_missing) > 0 then
    raise exception 'P1 failed: value-scoped search trigger(s) on % do not compare safety_gated', v_missing;
  end if;

  -- P2. Each table: three enabled triggers, and the bare one is gone.
  foreach v_tbl in array array['news', 'venue', 'personality'] loop
    select count(*) into v_n
      from pg_trigger t
     where not t.tgisinternal
       and t.tgname in ('trg_search_documents_' || v_tbl || '_ins',
                        'trg_search_documents_' || v_tbl || '_del',
                        'trg_search_documents_' || v_tbl || '_upd')
       and t.tgenabled <> 'D';
    if v_n <> 3 then
      raise exception 'P2 failed: expected 3 enabled % search triggers, found %', v_tbl, v_n;
    end if;
    if exists (select 1 from pg_trigger t
                where not t.tgisinternal
                  and t.tgname = 'trg_search_documents_' || v_tbl) then
      raise exception 'P2 failed: the unscoped trg_search_documents_% still exists', v_tbl;
    end if;
  end loop;

  -- P3. Coverage: every column the indexer reads (by alias, comments
  -- stripped) is compared by the _upd trigger. P3b refuses a vacuous pass.
  for v_tbl, v_fn, v_aliases in
    select * from (values
      ('news',        'search_documents_index_news',          'n'),
      ('venue',       'search_documents_index_venues',        'v|v2'),
      ('personality', 'search_documents_index_personalities', 'p')
    ) x
  loop
    select pg_get_triggerdef(t.oid) into v_def
      from pg_trigger t
     where not t.tgisinternal and t.tgname = 'trg_search_documents_' || v_tbl || '_upd';
    v_missing := '{}';
    v_n := 0;
    for v_col in
      select lower(split_part(m[1], '.', 2))
        from (select regexp_replace(pg_get_functiondef(('public.' || v_fn || '(uuid)')::regprocedure),
                                    '--[^' || chr(10) || ']*', '', 'g') as def) d,
             regexp_matches(d.def, '\m(?:' || v_aliases || ')\.[a-z_0-9]+', 'g') m
    loop
      v_n := v_n + 1;
      if v_col <> 'id' and position('new.' || v_col || ' ' in v_def || ' ') = 0
         and position('new.' || v_col || ')' in v_def) = 0 then
        v_missing := v_missing || v_col;
      end if;
    end loop;
    if v_n < 20 then
      raise exception 'P3b failed: only % column references found in % — the coverage check proved nothing', v_n, v_fn;
    end if;
    if cardinality(v_missing) > 0 then
      raise exception 'P3 failed: trg_search_documents_%_upd does not compare %, which % reads', v_tbl, v_missing, v_fn;
    end if;
  end loop;

  -- P4. The _upd triggers compare values and are not short-circuited.
  foreach v_tbl in array array['news', 'venue', 'personality'] loop
    select pg_get_triggerdef(t.oid) into v_def
      from pg_trigger t
     where not t.tgisinternal and t.tgname = 'trg_search_documents_' || v_tbl || '_upd';
    if v_def is null or position(' WHEN ' in v_def) = 0 then
      raise exception 'P4 failed: the % UPDATE search trigger has no WHEN clause', v_tbl;
    end if;
    if position('IS DISTINCT FROM' in upper(v_def)) = 0 then
      raise exception 'P4 failed: the % WHEN clause does not compare old to new', v_tbl;
    end if;
    if upper(v_def) ~ '\mTRUE\M' or upper(v_def) ~ '\mFALSE\M' then
      raise exception 'P4 failed: the % WHEN clause contains a bare TRUE/FALSE', v_tbl;
    end if;
  end loop;

  -- P5. INSERT/DELETE triggers stay unconditional.
  if exists (
    select 1 from pg_trigger t
     where t.tgname in ('trg_search_documents_news_ins', 'trg_search_documents_news_del',
                        'trg_search_documents_venue_ins', 'trg_search_documents_venue_del',
                        'trg_search_documents_personality_ins', 'trg_search_documents_personality_del')
       and position(' WHEN ' in pg_get_triggerdef(t.oid)) > 0
  ) then
    raise exception 'P5 failed: an INSERT/DELETE search trigger carries a WHEN clause';
  end if;
end
$verify$;
