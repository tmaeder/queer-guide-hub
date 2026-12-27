-- Convert the tag engine's earlier rating raises into content_rating_floor and
-- give those products their merchant label back.
--
-- From 2026-12-25 18:20 until 99991798371855 (content_rating_floor) deployed, the
-- engine could raise a rating only by overwriting `subcategory` with a department,
-- which removes the merchant label the v4 taxonomy reads (fine categories were
-- erased). Measured 2026-12-27: 177 products still carry an engine label that, if
-- reverted alone, would LOWER their rating; 27 of them lost a fine category.
--
-- For each: subcategory := the merchant label from content_revisions, and
-- content_rating_floor := the current content_rating. The rating trigger takes the
-- stricter of the two, so the rating does not move; the taxonomy trigger re-derives
-- group / fine / department from the merchant label.
--
-- Needs content_rating_floor (99991798371855). If it is absent this migration does
-- nothing and says so; it must not be merged before that one has applied.

select set_config('app.actor', 'migration:99991798372861', true);

do $conv$
declare v_n int;
begin
  if not exists (select 1 from pg_attribute
                  where attrelid = 'public.marketplace_listings'::regclass
                    and attname = 'content_rating_floor' and not attisdropped) then
    raise notice 'content_rating_floor missing; nothing converted';
    return;
  end if;

  create temp table _conv on commit drop as
  with r as (
    select distinct on (source_id) source_id as id, before, after
    from public.content_revisions
    where source_table = 'marketplace_listings'
      and created_at >= '2026-12-25 18:00+00'
      and 'subcategory' = any (changed_fields)
      and 'tagged_at' = any (changed_fields)
      and coalesce(actor, '') not like 'migration:%'
    order by source_id, seq
  )
  select r.id, r.before->>'subcategory' as old_sub, l.content_rating as cur_rating
  from r
  join public.marketplace_listings l on l.id = r.id
  where nullif(btrim(r.before->>'subcategory'), '') is not null
    and l.subcategory is not distinct from r.after->>'subcategory'
    and array_position(array['sfw','suggestive','adult','explicit'],
          public.marketplace_content_rating(r.before->>'subcategory', l.title, l.description))
      < array_position(array['sfw','suggestive','adult','explicit'], l.content_rating);

  update public.marketplace_listings l
     set subcategory = c.old_sub,
         content_rating_floor = c.cur_rating
    from _conv c
   where l.id = c.id;
  get diagnostics v_n = row_count;

  if exists (select 1 from _conv c join public.marketplace_listings l on l.id = c.id
              where l.content_rating is distinct from c.cur_rating) then
    raise exception 'a converted listing changed content rating';
  end if;
  raise notice 'converted % engine raises to rating floors', v_n;
end
$conv$;
