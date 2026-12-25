-- Remove the Pride tag from marketplace products that carry no Pride evidence.
--
-- news-pride is the one "Pride" tag (occ-pride was merged into it by
-- 20340101100000). Measured 2026-12-25 over its 6,626 product assignments:
--   5,379  title/description says pride / rainbow / Regenbogen / CSD     keep
--     781  only the merchant's own product data says it (Pride collection) keep
--     466  no Pride signal anywhere: lube, harnesses, anal beads, bear socks,
--          a "Daddy On Board" sticker                                       remove
-- Every row is assignment_source='legacy' with no evidence, so the writer is not
-- attributable. The tag engine (marketplace-tag-backfill) only assigns pride from
-- a literal text match, so it will not re-add these.
--
-- Selected by predicate, not a frozen id list: the corpus moves. The removed
-- listing ids are recorded in ONE tag_change_log row so the removal can be
-- replayed back (insert tag_id + each entity_id).

do $mig$
declare
  v_tag uuid;
  v_ids uuid[];
begin
  select id into v_tag from public.unified_tags where slug = 'news-pride';
  if v_tag is null then
    raise notice 'news-pride not present here; skipping';
    return;
  end if;

  select coalesce(array_agg(u.entity_id order by u.entity_id), '{}') into v_ids
  from public.unified_tag_assignments u
  join public.marketplace_listings l on l.id = u.entity_id
  where u.tag_id = v_tag
    and u.entity_type = 'marketplace_listing'
    and (l.title || ' ' || coalesce(l.description, '')) !~* '(pride|rainbow|regenbogen|\mcsd\M)'
    and not exists (
      select 1 from public.marketplace_listing_sources s
      where s.listing_id = l.id
        and s.raw::text ~* '(pride|rainbow|regenbogen|\mcsd\M)');

  if cardinality(v_ids) = 0 then
    raise notice 'no unsupported news-pride product assignments';
    return;
  end if;

  insert into public.tag_change_log (tag_id, action_type, before_data, actor, reason, created_at)
  values (v_tag, 'assignments_removed',
          jsonb_build_object('entity_type', 'marketplace_listing', 'entity_ids', to_jsonb(v_ids)),
          'migration:99991798214903',
          'Pride tag on products with no Pride wording in title, description or merchant data',
          now());

  delete from public.unified_tag_assignments
  where tag_id = v_tag and entity_type = 'marketplace_listing' and entity_id = any (v_ids);

  raise notice 'removed % unsupported news-pride product assignments', cardinality(v_ids);
end
$mig$;

do $verify$
declare
  v_tag uuid;
  v_left int;
  v_kept int;
begin
  select id into v_tag from public.unified_tags where slug = 'news-pride';
  if v_tag is null then return; end if;

  select count(*) into v_left
  from public.unified_tag_assignments u
  join public.marketplace_listings l on l.id = u.entity_id
  where u.tag_id = v_tag and u.entity_type = 'marketplace_listing'
    and (l.title || ' ' || coalesce(l.description, '')) !~* '(pride|rainbow|regenbogen|\mcsd\M)'
    and not exists (
      select 1 from public.marketplace_listing_sources s
      where s.listing_id = l.id and s.raw::text ~* '(pride|rainbow|regenbogen|\mcsd\M)');
  if v_left <> 0 then
    raise exception 'still % unsupported news-pride product assignments', v_left;
  end if;

  -- Mirror: the supported rows must survive (a sweep that took everything passes the check above).
  select count(*) into v_kept
  from public.unified_tag_assignments
  where tag_id = v_tag and entity_type = 'marketplace_listing';
  if v_kept = 0 and exists (select 1 from public.marketplace_listings
                            where title ~* '\mpride\M' and status = 'active') then
    raise exception 'news-pride removed from every product, including supported ones';
  end if;
end
$verify$;
