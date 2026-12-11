-- Glossary terms hidden from signed-out visitors must also be hidden from
-- signed-out SEARCH.
--
-- unified_tags_public_gated_read hides a tag from anon when
-- tag_is_anon_gated(is_sensitive, verification_status) is true (sensitive and
-- not reviewed/locked, 20261220113000). Search never applied that rule:
--   * search_documents_index_tags (99991796218367) filters status, merge,
--     deprecation, publication_role and restoration only, so an active
--     sensitive unreviewed term is indexed;
--   * set_search_document_safety_gated() has no 'tag' branch, so its row gets
--     safety_gated = false;
--   * every anon search path (search-proxy /search, /autocomplete,
--     /recommendations, /similar, get_trending_entities, and the public MCP
--     tools, which call the search-proxy anonymously) excludes only
--     safety_gated rows.
-- So the term's name and description reach anyone. Signed-in members keep
-- seeing it, as RLS allows.
--
-- Four parts, each idempotent:
--   1. a 'tag' branch in set_search_document_safety_gated(), patched in place
--      (the 99991796219881 pattern) so other branches stay as they are live;
--   2. is_sensitive and verification_status added to trg_search_documents_tag's
--      UPDATE OF list, or a tag marked sensitive would never be reindexed;
--   3. search_documents_sync() rewrites the flag at once when the gate flips,
--      instead of waiting for the queued reindex;
--   4. a batched backfill of existing tag rows.

select pg_advisory_xact_lock(hashtext('search_reindex_drain'));

-- 1. The safety mirror learns about tags.
-- Searches run on a comment-stripped copy (scripts/check-functiondef-asserts.mjs);
-- the rewrite runs on the real body, and fails if the anchor was not found.
do $patch$
declare c text; d text; v_new text;
begin
  select regexp_replace(pg_get_functiondef('public.set_search_document_safety_gated()'::regprocedure),
         '--[^' || chr(10) || ']*', '', 'g') into c;
  if position('when ''tag''' in c) = 0 then
    select pg_get_functiondef('public.set_search_document_safety_gated()'::regprocedure) into d;
    v_new := replace(d, 'else false',
      'when ''tag'' then coalesce((select public.tag_is_anon_gated(is_sensitive, verification_status)
                                     from public.unified_tags where id = new.entity_id), false)
      else false');
    if v_new = d then
      raise exception 'tag_search_anon_gate: unexpected set_search_document_safety_gated body';
    end if;
    execute v_new;
  end if;
end $patch$;

-- 2. A change to either gate column must reindex the term.
do $trigger$
declare d text; v_new text;
begin
  select pg_get_triggerdef(oid) into d from pg_trigger
   where tgrelid = 'public.unified_tags'::regclass and tgname = 'trg_search_documents_tag';
  if d is null then
    raise exception 'tag_search_anon_gate: trg_search_documents_tag missing';
  end if;
  if position('UPDATE OF ' in d) = 0 then
    raise exception 'tag_search_anon_gate: trg_search_documents_tag is not column-scoped: %', d;
  end if;
  v_new := d;
  if position('verification_status' in v_new) = 0 then
    v_new := replace(v_new, 'UPDATE OF ', 'UPDATE OF verification_status, ');
  end if;
  if position('is_sensitive' in v_new) = 0 then
    v_new := replace(v_new, 'UPDATE OF ', 'UPDATE OF is_sensitive, ');
  end if;
  if v_new <> d then
    execute 'drop trigger trg_search_documents_tag on public.unified_tags';
    execute v_new;
  end if;
end $trigger$;

-- 2b. Gate immediately. search_documents_sync() only enqueues a reindex, and
-- the drain can lag (hours when the queue is backed up), so a term marked
-- sensitive would stay in anon search until then. Mirror the 99991796219881
-- marketplace block: when the gate flips, rewrite the flag on the spot. The
-- BEFORE trigger re-derives it from unified_tags, which already shows NEW.
do $sync$
declare c text; d text; v_new text;
begin
  select regexp_replace(pg_get_functiondef('public.search_documents_sync()'::regprocedure),
         '--[^' || chr(10) || ']*', '', 'g') into c;
  if position('tag_is_anon_gated' in c) = 0 then
    select pg_get_functiondef('public.search_documents_sync()'::regprocedure) into d;
    v_new := replace(d, E'  begin\n    insert into public.search_reindex_queue',
         E'  if tg_argv[0]=''tag'' and tg_op=''UPDATE'' then\n'
      || E'    if public.tag_is_anon_gated(new.is_sensitive, new.verification_status)\n'
      || E'       is distinct from public.tag_is_anon_gated(old.is_sensitive, old.verification_status) then\n'
      || E'      update public.search_documents\n'
      || E'         set safety_gated = public.tag_is_anon_gated(new.is_sensitive, new.verification_status)\n'
      || E'       where entity_type=''tag'' and entity_id=new.id;\n'
      || E'    end if;\n  end if;\n'
      || E'  begin\n    insert into public.search_reindex_queue');
    if v_new = d then
      raise exception 'tag_search_anon_gate: unexpected search_documents_sync body';
    end if;
    execute v_new;
  end if;
end $sync$;

-- 3. Backfill. Only gated rows can be wrong (no tag row was ever gated before),
-- and an UPDATE fires the BEFORE trigger, which re-derives the flag itself.
do $backfill$
declare v_n int; v_total int := 0; v_rounds int := 0;
begin
  loop
    update public.search_documents sd set safety_gated = true
     where sd.entity_type = 'tag'
       and sd.entity_id in (
         select d.entity_id
           from public.search_documents d
           join public.unified_tags t on t.id = d.entity_id
          where d.entity_type = 'tag' and not d.safety_gated
            and public.tag_is_anon_gated(t.is_sensitive, t.verification_status)
          limit 500);
    get diagnostics v_n = row_count;
    exit when v_n = 0;
    v_total := v_total + v_n;
    v_rounds := v_rounds + 1;
    if v_rounds > 200 then
      raise exception 'tag_search_anon_gate: backfill did not converge after % rows', v_total;
    end if;
  end loop;
  raise notice 'tag_search_anon_gate: gated % tag search row(s)', v_total;
end $backfill$;

-- Postconditions.
do $verify$
declare d text; v_bad bigint; v_over bigint; v_gated bigint; v_tags bigint;
begin
  select regexp_replace(pg_get_functiondef('public.set_search_document_safety_gated()'::regprocedure),
         '--[^' || chr(10) || ']*', '', 'g') into d;
  if position('tag_is_anon_gated' in d) = 0 then
    raise exception 'tag_search_anon_gate P1: safety mirror has no tag branch';
  end if;

  select pg_get_triggerdef(oid) into d from pg_trigger
   where tgrelid = 'public.unified_tags'::regclass and tgname = 'trg_search_documents_tag';
  if d is null or position('is_sensitive' in d) = 0 or position('verification_status' in d) = 0 then
    raise exception 'tag_search_anon_gate P2: tag search trigger does not fire on the gate columns: %', d;
  end if;

  select regexp_replace(pg_get_functiondef('public.search_documents_sync()'::regprocedure),
         '--[^' || chr(10) || ']*', '', 'g') into d;
  if position('tag_is_anon_gated(new.is_sensitive' in d) = 0
     or position('insert into public.search_reindex_queue' in d) = 0 then
    raise exception 'tag_search_anon_gate P2b: search_documents_sync does not gate tags immediately';
  end if;

  -- P3: no anon-gated term is visible to anon search.
  select count(*) into v_bad
    from public.search_documents sd
    join public.unified_tags t on t.id = sd.entity_id
   where sd.entity_type = 'tag' and not sd.safety_gated
     and public.tag_is_anon_gated(t.is_sensitive, t.verification_status);
  if v_bad <> 0 then
    raise exception 'tag_search_anon_gate P3: % gated term(s) still visible to anon search', v_bad;
  end if;

  -- P4: no public term was hidden by mistake.
  select count(*) into v_over
    from public.search_documents sd
    join public.unified_tags t on t.id = sd.entity_id
   where sd.entity_type = 'tag' and sd.safety_gated
     and not public.tag_is_anon_gated(t.is_sensitive, t.verification_status);
  if v_over <> 0 then
    raise exception 'tag_search_anon_gate P4: % public term(s) marked gated', v_over;
  end if;

  select count(*), count(*) filter (where safety_gated) into v_tags, v_gated
    from public.search_documents where entity_type = 'tag';
  raise notice 'tag_search_anon_gate: % tag search rows, % gated', v_tags, v_gated;
end $verify$;
