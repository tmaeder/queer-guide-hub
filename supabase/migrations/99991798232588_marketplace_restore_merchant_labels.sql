-- Restore merchant subcategory labels the tag engine overwrote after it was
-- re-enabled on 2026-12-25 (runs from 18:20 UTC on).
--
-- Writing `subcategory` re-runs the v4 taxonomy trigger, which reads the raw
-- merchant label as evidence. In the 18:20 and 20:20 runs the engine rewrote 121
-- labels; that erased 23 fine categories and changed 16 category groups and 8
-- departments. The engine now writes `subcategory` only when that raises the
-- content rating (subcategoryAction, PR #7261).
--
-- This puts the old label back on every such product where that does NOT lower
-- the content rating, i.e. exactly the writes the new rule would not have made.
-- The trigger then re-derives group / fine / department from the same inputs as
-- before; a rolled-back dry run on prod restored all 102 eligible products to
-- their pre-engine fine category, group and department.
--
-- Source of the old values: content_revisions (an engine write changes both
-- subcategory and tagged_at). A product whose label changed again since is left
-- alone. The revert is itself recorded in content_revisions.

select set_config('app.actor', 'migration:99991798232588', true);

create temp table _restore as
with r as (
  select distinct on (source_id) source_id as id, before, after
  from public.content_revisions
  where source_table = 'marketplace_listings'
    and created_at >= '2026-12-25 18:00+00'
    and 'subcategory' = any (changed_fields)
    and 'tagged_at' = any (changed_fields)
  order by source_id, seq
)
select r.id, r.before->>'subcategory' as old_sub, l.content_rating as cur_rating
from r
join public.marketplace_listings l on l.id = r.id
where l.subcategory is not distinct from r.after->>'subcategory'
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
