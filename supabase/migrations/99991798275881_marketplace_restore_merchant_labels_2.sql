-- Restore merchant labels the tag engine still overwrote after PR #7261
-- (2026-12-25 22:20 .. the deploy of this fix).
--
-- #7261 let the engine write `subcategory` only when the content rating rises, but
-- judged "rises" with contentTierRank(), a TS mirror with fewer keywords than
-- marketplace_content_rating(). It underrated the current product, so 10 of 41
-- relabels in the next three runs swapped an equivalent merchant label without any
-- rating change ('bondage' -> 'BDSM and Bondage'); one erased a fine category
-- ('G-Punkt-Vibrator', g_spot). The engine now asks marketplace_content_rating()
-- for both sides.
--
-- Same rule as 99991798232588: put the old label back when the product still
-- carries the engine's label, the old label was not empty (filling an empty label
-- is kept), and restoring it does not lower the content rating. The trigger
-- re-derives the taxonomy. Reverts are recorded in content_revisions.

select set_config('app.actor', 'migration:99991798275881', true);

create temp table _restore as
with r as (
  select distinct on (source_id) source_id as id, before, after
  from public.content_revisions
  where source_table = 'marketplace_listings'
    and created_at >= '2026-12-25 21:45+00'
    and 'subcategory' = any (changed_fields)
    and 'tagged_at' = any (changed_fields)
  order by source_id, seq
)
select r.id, r.before->>'subcategory' as old_sub, l.content_rating as cur_rating
from r
join public.marketplace_listings l on l.id = r.id
where nullif(btrim(r.before->>'subcategory'), '') is not null
  and l.subcategory is not distinct from r.after->>'subcategory'
  and array_position(array['sfw','suggestive','adult','explicit'],
        public.marketplace_content_rating(r.before->>'subcategory', l.title, l.description))
   >= array_position(array['sfw','suggestive','adult','explicit'], l.content_rating);

update public.marketplace_listings l
   set subcategory = r.old_sub
  from _restore r
 where l.id = r.id;

do $verify$
declare v_down int; v_n int;
begin
  select count(*) into v_n from _restore;
  select count(*) into v_down
  from _restore r join public.marketplace_listings l on l.id = r.id
  where array_position(array['sfw','suggestive','adult','explicit'], l.content_rating)
      < array_position(array['sfw','suggestive','adult','explicit'], r.cur_rating);
  if v_down <> 0 then
    raise exception '% restored listings lost content rating', v_down;
  end if;
  raise notice 'restored % merchant labels', v_n;
end
$verify$;

drop table _restore;
