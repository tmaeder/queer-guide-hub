-- Value-scope the search triggers on news_articles, venues and personalities.
--
-- Until now each of these fired search_documents_sync() on EVERY update, so a
-- write that changed nothing search reads still queued a reindex, and the
-- every-minute search_reindex_drain paid ~340 ms per queued row for it.
-- Measured on prod 2026-12-11 (docs/audits/2026-12-db-load-sync/):
--
--   table          updates/day   share that change a column the indexer reads
--   news_articles      ~18,000   ~26 %
--   venues             ~10,100   ~16 %
--   personalities       ~2,200   ~68 %
--
-- (updates/day from pg_stat_user_tables over 18.8 days; the share from
-- content_revisions, which records an update only when a non-ignored column
-- changed, intersected with the columns each indexer reads.)
--
-- The drain cost ~8,200 DB-seconds a day after the 2026-12-07 upsert-in-place
-- fix (99991796678818). The same pattern already runs on organizations
-- (99991791966722), events (99991792259936) and marketplace.
--
-- ONE DIFFERENCE FROM THOSE PRECEDENTS, AND IT IS DELIBERATE: the UPDATE
-- trigger has a WHEN clause and NO `UPDATE OF` column list. `UPDATE OF` fires
-- on the columns named in the statement, not on what BEFORE triggers wrote,
-- and venues has BEFORE triggers that derive city, country and safety_gated
-- from city_id / country_id (trg_venues_geo_derive, the safety-gate trigger).
-- `UPDATE venues SET city_id = …` names none of the derived columns, so an
-- `UPDATE OF (city, country, safety_gated, …)` trigger would not fire and the
-- search document would keep the old city or the old gate. A WHEN-only
-- trigger is evaluated against the final row, after every BEFORE trigger.
--
-- Compared columns are exactly the <alias>.<column> references in the live
-- search_documents_index_* bodies, read with pg_get_functiondef on
-- 2026-12-11, plus safety_gated on venues: set_search_document_safety_gated()
-- copies the entity's safety_gated onto the search row only when that row is
-- written, and recompute_safety_gated_for_country() writes safety_gated and
-- nothing else, so leaving it out would keep a newly gated venue visible in
-- anonymous search (the hole 99991792259936 closed for organizations).
-- news_articles and personalities are not mirrored by that function.
--
-- INSERT and DELETE stay unconditional (a WHEN cannot reference OLD on INSERT
-- or NEW on DELETE).
--
-- The swap takes ACCESS EXCLUSIVE on each table. search_reindex_drain holds a
-- read lock for part of every minute, so each swap retries under a 2 s
-- lock_timeout instead of queueing every reader behind a pending lock.
--
-- Reverse with one migration that recreates the three single triggers as
-- `AFTER INSERT OR DELETE OR UPDATE … FOR EACH ROW EXECUTE FUNCTION
-- search_documents_sync('<type>')`.

do $swap$
declare
  v_attempt int;
  v_max     int := 20;
  v_tbl     text;
begin
  -- news_articles -------------------------------------------------------
  v_tbl := 'news_articles';
  v_attempt := 0;
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      drop trigger if exists trg_search_documents_news     on public.news_articles;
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
        after update on public.news_articles
        for each row
        when (
             old.title              is distinct from new.title
          or old.title_i18n         is distinct from new.title_i18n
          or old.excerpt            is distinct from new.excerpt
          or old.category           is distinct from new.category
          or old.category_canonical is distinct from new.category_canonical
          or old.tags               is distinct from new.tags
          or old.is_featured        is distinct from new.is_featured
          or old.quality_score      is distinct from new.quality_score
          or old.quality_status     is distinct from new.quality_status
          or old.published_at       is distinct from new.published_at
          or old.slug               is distinct from new.slug
          or old.image_url          is distinct from new.image_url
          or old.duplicate_of_id    is distinct from new.duplicate_of_id
          or old.archived_at        is distinct from new.archived_at
        )
        execute function search_documents_sync('news');
      exit;
    exception when lock_not_available then
      if v_attempt >= v_max then
        raise exception 'could not lock % in % attempts; re-run the deploy', v_tbl, v_max;
      end if;
      perform pg_sleep(2);
    end;
  end loop;

  -- venues --------------------------------------------------------------
  v_tbl := 'venues';
  v_attempt := 0;
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      drop trigger if exists trg_search_documents_venue     on public.venues;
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
        after update on public.venues
        for each row
        when (
             old.name                     is distinct from new.name
          or old.name_i18n                is distinct from new.name_i18n
          or old.description              is distinct from new.description
          or old.description_i18n         is distinct from new.description_i18n
          or old.city                     is distinct from new.city
          or old.country                  is distinct from new.country
          or old.category                 is distinct from new.category
          or old.tags                     is distinct from new.tags
          or old.target_groups            is distinct from new.target_groups
          or old.accessibility_attributes is distinct from new.accessibility_attributes
          or old.is_featured              is distinct from new.is_featured
          or old.latitude                 is distinct from new.latitude
          or old.longitude                is distinct from new.longitude
          or old.closed_at                is distinct from new.closed_at
          or old.quality_score            is distinct from new.quality_score
          or old.slug                     is distinct from new.slug
          or old.logo_url                 is distinct from new.logo_url
          or old.images                   is distinct from new.images
          or old.content_language         is distinct from new.content_language
          or old.data_source              is distinct from new.data_source
          or old.duplicate_of_id          is distinct from new.duplicate_of_id
          or old.review_status            is distinct from new.review_status
          or old.safety_gated             is distinct from new.safety_gated
        )
        execute function search_documents_sync('venue');
      exit;
    exception when lock_not_available then
      if v_attempt >= v_max then
        raise exception 'could not lock % in % attempts; re-run the deploy', v_tbl, v_max;
      end if;
      perform pg_sleep(2);
    end;
  end loop;

  -- personalities -------------------------------------------------------
  v_tbl := 'personalities';
  v_attempt := 0;
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      drop trigger if exists trg_search_documents_personality     on public.personalities;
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
        after update on public.personalities
        for each row
        when (
             old.name             is distinct from new.name
          or old.name_i18n        is distinct from new.name_i18n
          or old.description      is distinct from new.description
          or old.description_i18n is distinct from new.description_i18n
          or old.bio              is distinct from new.bio
          or old.profession       is distinct from new.profession
          or old.roles            is distinct from new.roles
          or old.nationality      is distinct from new.nationality
          or old.lgbti_connection is distinct from new.lgbti_connection
          or old.is_living        is distinct from new.is_living
          or old.is_featured      is distinct from new.is_featured
          or old.tags             is distinct from new.tags
          or old.quality_score    is distinct from new.quality_score
          or old.slug             is distinct from new.slug
          or old.image_url        is distinct from new.image_url
          or old.duplicate_of_id  is distinct from new.duplicate_of_id
          or old.visibility       is distinct from new.visibility
        )
        execute function search_documents_sync('personality');
      exit;
    exception when lock_not_available then
      if v_attempt >= v_max then
        raise exception 'could not lock % in % attempts; re-run the deploy', v_tbl, v_max;
      end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$swap$;

-- Postconditions. They read the LIVE indexer bodies and the LIVE trigger
-- definitions, so they hold against whatever the database actually runs.
do $verify$
declare
  r          record;
  v_def      text;
  v_when     text;
  v_col      text;
  v_missing  text[];
  v_refs     int;
  v_n        int;
  v_mirror   text;
begin
  select pg_get_functiondef('public.set_search_document_safety_gated()'::regprocedure)
    into v_mirror;

  for r in
    select * from (values
      ('news_articles', 'trg_search_documents_news',        'search_documents_index_news',          'n', 10),
      ('venues',        'trg_search_documents_venue',       'search_documents_index_venues',        'v', 15),
      ('personalities', 'trg_search_documents_personality', 'search_documents_index_personalities', 'p', 12)
    ) as t(tbl, trg, fn, alias, min_refs)
  loop
    -- P1: exactly the three split triggers exist and are enabled.
    select count(*) into v_n
      from pg_trigger t
     where t.tgrelid = ('public.' || r.tbl)::regclass
       and not t.tgisinternal
       and t.tgname in (r.trg || '_ins', r.trg || '_del', r.trg || '_upd')
       and t.tgenabled <> 'D';
    if v_n <> 3 then
      raise exception 'P1 failed on %: expected 3 enabled search triggers, found %', r.tbl, v_n;
    end if;

    -- P2: the unscoped trigger is gone.
    if exists (select 1 from pg_trigger t
                where t.tgrelid = ('public.' || r.tbl)::regclass
                  and t.tgname = r.trg) then
      raise exception 'P2 failed on %: the unscoped % still exists', r.tbl, r.trg;
    end if;

    select pg_get_triggerdef(t.oid)
      into v_when
      from pg_trigger t
     where t.tgrelid = ('public.' || r.tbl)::regclass
       and t.tgname = r.trg || '_upd';

    -- P3: WHEN-only. A column list would miss columns derived by BEFORE triggers.
    if exists (select 1 from pg_trigger t
                where t.tgrelid = ('public.' || r.tbl)::regclass
                  and t.tgname = r.trg || '_upd'
                  and t.tgattr::text <> '') then
      raise exception 'P3 failed on %: the UPDATE trigger has an UPDATE OF column list', r.tbl;
    end if;
    if position(' WHEN ' in v_when) = 0
       or position('IS DISTINCT FROM' in upper(v_when)) = 0 then
      raise exception 'P3 failed on %: the UPDATE trigger does not compare old to new', r.tbl;
    end if;
    if upper(v_when) ~ '\mTRUE\M' or upper(v_when) ~ '\mFALSE\M' then
      raise exception 'P3 failed on %: the WHEN clause contains a bare TRUE/FALSE', r.tbl;
    end if;

    -- P4: every column the live indexer reads is compared.
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    v_missing := '{}';
    v_refs := 0;
    for v_col in
      select distinct lower(substring(m[1] from length(r.alias) + 2))
        from regexp_matches(v_def, '\m' || r.alias || '\.[a-z_][a-z0-9_]*', 'g') m
    loop
      v_refs := v_refs + 1;
      if v_col <> 'id' and v_when !~ ('\mnew\.' || v_col || '\M') then
        v_missing := v_missing || v_col;
      end if;
    end loop;
    if v_refs < r.min_refs then
      raise exception 'P4b failed on %: only % distinct %.<column> references found in % — the coverage check proved nothing', r.tbl, v_refs, r.alias, r.fn;
    end if;
    if cardinality(v_missing) > 0 then
      raise exception 'P4 failed on %: the UPDATE trigger does not compare %, which % reads', r.tbl, v_missing, r.fn;
    end if;

    -- P5: a table whose safety_gated is mirrored onto search_documents must
    -- compare safety_gated.
    if v_mirror ~* ('\mfrom public\.' || r.tbl || '\M')
       and v_when !~ '\mnew\.safety_gated\M' then
      raise exception 'P5 failed on %: safety_gated is mirrored into search but not compared', r.tbl;
    end if;

    -- P6: INSERT and DELETE stay unconditional.
    if exists (select 1 from pg_trigger t
                where t.tgrelid = ('public.' || r.tbl)::regclass
                  and t.tgname in (r.trg || '_ins', r.trg || '_del')
                  and position(' WHEN ' in pg_get_triggerdef(t.oid)) > 0) then
      raise exception 'P6 failed on %: the INSERT/DELETE triggers must stay unconditional', r.tbl;
    end if;
  end loop;

  -- P5b: the mirror check above must be able to fire at all.
  if v_mirror !~* '\mfrom public\.venues\M' then
    raise exception 'P5b failed: set_search_document_safety_gated() no longer reads venues — re-check which tables need safety_gated compared';
  end if;
end
$verify$;
