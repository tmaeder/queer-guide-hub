-- A festival brand with a NULL brand_key is invisible on /festivals and absent
-- from festivals_crawlable, with nothing reporting it.
--
-- `useFestivalDirectory` (src/hooks/useFestivals.ts) reads `festivals` filtered
-- `.not('brand_key','is',null)`, and the view `festivals_crawlable` carries the
-- same `where f.brand_key is not null`. So the column is not bookkeeping: it is
-- the gate on both the reader-facing hub and the crawler surface. A row that
-- misses it keeps its brand page at /festivals/<slug> and its editions, and
-- simply never appears in the directory or the sitemap-feeding view.
--
-- Measured on prod: exactly 1 of 545 festivals rows has brand_key NULL --
-- `arosa-gay-ski-week`, created 2026-12-02, whose current edition carries 51
-- programme children and runs 2027-01-16..23. The other 67 brands created that
-- same day all carry a key, so this is one row rather than a producer that has
-- stopped writing the column.
--
-- Found by the nightly e2e, which was RIGHT: e2e/festival-brands.spec.ts picks
-- the upcoming branded edition with the largest programme and asserts the hub
-- links its brand. That picker selected Arosa (51), the hub omitted it, and the
-- spec failed on four consecutive nights. Verified in a real browser against
-- prod before writing this: /festivals renders 103 brand links, expanding the
-- January group brings it to 117 including /festivals/aspen-gay-ski-week, and
-- Arosa is absent at every step -- so the collapse-by-month is not the cause.
--
-- brand_key is written by NOTHING in this repo: there is no default, no
-- generated expression and no trigger on `festivals` that touches it (checked
-- pg_attrdef and pg_trigger, not inferred). Its only writer is
-- run_festival_brand_link, exactly as the column comment from
-- 99991795355942_festival_brands says.
--
-- RE-RUNNING THAT LINKER WOULD HAVE MADE THIS WORSE, which is why this is a
-- backfill and not a function call: it resolves an existing brand with
-- `where f.brand_key = v_key and f.city_id = r.city_id`, so a row whose key is
-- NULL cannot be found by it, and the next pass would INSERT A SECOND brand for
-- Arosa rather than repair the first. Backfilling the key is also what restores
-- that lookup, so the linker becomes idempotent for this brand again.
--
-- The value is DERIVED with the two functions the column comment names --
-- dedup_despace(festival_brand_name(title)) -- rather than hand-written, so it
-- cannot drift from what the linker would compute next year. For Arosa that is
-- 'arosagayskiweek'; checked against the partial unique index
-- festivals_brand_key_city_uniq (brand_key, city_id) for a collision: none.
--
-- Scoped to rows that have a live edition to derive a title from, and the
-- edition's own city must equal the brand's -- the P3 invariant of
-- 99991795355942 -- so this can never key a brand off an edition in another city.

with target as (
  select f.id,
         public.dedup_despace(public.festival_brand_name(e.title)) as key
    from public.festivals f
    cross join lateral (
      select e.title, e.city_id
        from public.events e
       where e.festival_id = f.id
         and e.duplicate_of_id is null
         and coalesce(e.status, '') <> 'cancelled'
       order by e.start_date desc
       limit 1
    ) e
   where f.brand_key is null
     and f.city_id is not distinct from e.city_id
     and public.dedup_despace(public.festival_brand_name(e.title)) <> ''
)
update public.festivals f
   set brand_key = t.key
  from target t
 where f.id = t.id
   -- Never collide with the partial unique index; leave such a row for a human.
   and not exists (
     select 1 from public.festivals x
      where x.brand_key = t.key
        and x.city_id is not distinct from f.city_id
        and x.id <> f.id
   );

do $verify$
declare
  v_bad integer;
  v_total integer;
begin
  -- Positive control: a corpus with no brands makes every check below vacuous.
  select count(*) into v_total from public.festivals where brand_key is not null;
  if v_total < 100 then
    raise exception 'P1 failed: only % keyed festival brands -- refusing to read this as clean', v_total;
  end if;

  -- The reached state, corpus-wide rather than for one slug: no brand that has a
  -- still-running or upcoming edition may be missing from the hub and the
  -- crawlable view. Stated positively so a row vanishing from `festivals`
  -- entirely cannot satisfy it.
  select count(*) into v_bad
    from public.festivals f
   where f.brand_key is null
     and exists (
       select 1 from public.events e
        where e.festival_id = f.id
          and e.duplicate_of_id is null
          and coalesce(e.status, '') <> 'cancelled'
          and coalesce(e.end_date, e.start_date) >= now()
     );
  if v_bad <> 0 then
    raise exception 'P2 failed: % festival brand(s) with a live edition still carry brand_key NULL, so the hub and festivals_crawlable both omit them', v_bad;
  end if;

  -- P3/P4 name specific prod rows, so they are guarded on the row EXISTING.
  -- Asserting them unconditionally made them exact-match PRECONDITIONS wearing a
  -- postcondition's clothes: CI builds this from a dated snapshot that predates
  -- the 2026-12-02 Arosa row, so the first version of this file raised
  -- 'P3 failed' there and took the whole `db push` down with it. On prod both
  -- rows exist, so both are really checked; on a fresh or trimmed database they
  -- correctly say nothing. The corpus-wide claim this migration exists to reach
  -- is P2, which is unconditional.

  -- The repaired row is reachable by the exact lookup run_festival_brand_link
  -- uses, which is what makes next year's pass idempotent instead of duplicating.
  if exists (select 1 from public.festivals where slug = 'arosa-gay-ski-week')
     and not exists (
       select 1 from public.festivals
        where slug = 'arosa-gay-ski-week' and brand_key = 'arosagayskiweek'
     ) then
    raise exception 'P3 failed: arosa-gay-ski-week exists but did not take the derived brand_key';
  end if;

  -- Mirror: a brand that was already keyed must not have been touched. Without
  -- this, a sweep that keyed everything from the wrong edition would satisfy P2.
  if exists (select 1 from public.festivals where slug = 'aspen-gay-ski-week')
     and not exists (
       select 1 from public.festivals
        where slug = 'aspen-gay-ski-week' and brand_key = 'aspengayskiweek'
     ) then
    raise exception 'P4 failed: a previously keyed brand lost its key';
  end if;
end
$verify$;
