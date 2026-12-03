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

-- A snapshot taken BEFORE the write, so the over-reach mirror below is a
-- measurement rather than a promise. Portable: it needs no specific row.
create temp table _fb_before on commit drop as
  select id, brand_key from public.festivals;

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
  -- P1 positive control: a corpus with almost no brands makes the rest vacuous.
  select count(*) into v_total from public.festivals where brand_key is not null;
  if v_total < 100 then
    raise exception 'P1 failed: only % keyed festival brands -- refusing to read this as clean', v_total;
  end if;

  -- P2 is the reached state and the reason this file exists: no brand that has a
  -- still-running or upcoming edition IN ITS OWN CITY may be missing from the hub
  -- and from festivals_crawlable. Scoped to what is actually derivable, because a
  -- brand whose edition rows are absent cannot be keyed by anything here -- which
  -- is exactly the shape that made the first two attempts at this file fail in CI
  -- on correct code.
  select count(*) into v_bad
    from public.festivals f
   where f.brand_key is null
     and exists (
       select 1 from public.events e
        where e.festival_id = f.id
          and e.duplicate_of_id is null
          and coalesce(e.status, '') <> 'cancelled'
          and coalesce(e.end_date, e.start_date) >= now()
          and f.city_id is not distinct from e.city_id
          and public.dedup_despace(public.festival_brand_name(e.title)) <> ''
     );
  if v_bad <> 0 then
    raise exception 'P2 failed: % festival brand(s) with a derivable live edition still carry brand_key NULL, so the hub and festivals_crawlable both omit them', v_bad;
  end if;

  -- P3 mirror, against the pre-write snapshot: this migration may only fill a
  -- NULL. A row that already had a key must come out byte-identical. Without
  -- this, a sweep that re-keyed every brand off the wrong edition would satisfy
  -- P1 and P2 and look like a success.
  select count(*) into v_bad
    from _fb_before b
    join public.festivals f on f.id = b.id
   where b.brand_key is not null
     and f.brand_key is distinct from b.brand_key;
  if v_bad <> 0 then
    raise exception 'P3 failed: % already-keyed brand(s) had brand_key rewritten', v_bad;
  end if;

  -- P4: and the keyed set may only grow.
  select count(*) into v_bad
    from _fb_before b
    join public.festivals f on f.id = b.id
   where b.brand_key is not null and f.brand_key is null;
  if v_bad <> 0 then
    raise exception 'P4 failed: % brand(s) lost their key', v_bad;
  end if;

  raise notice 'festival brand_key backfill: % keyed brands', v_total;
end
$verify$;
