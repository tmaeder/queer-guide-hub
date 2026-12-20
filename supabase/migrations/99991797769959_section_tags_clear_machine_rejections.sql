begin;
set local lock_timeout = '10s';

-- Section tags blocked by machine rejections.
--
-- 99991797749351 tagged every cruise sailing 'cruise' and every group trip
-- 'tour', but skipped 13 sailings and 22 tours: each had a rejected
-- tag_suggestion for that tag, and entity_tags_before_write treats any
-- rejection as final. All 35 were written by the automated evidence review
-- (reason "Source evidence requires review", no reviewer). That review judges
-- a tag from the row's text; these tags follow from section membership (a
-- cruise_sailings row, a group_trip departure), so the rejection does not
-- apply. Rejections with a human reviewer are left alone.
--
-- The rejections become 'superseded' (an existing status that does not block
-- the trigger), and the tag is added in legacy mode.

create temporary table _machine_rejections on commit drop as
select q.id, q.entity_id, u.slug
from public.tag_suggestions q
join public.unified_tags u on u.id = q.tag_id
join public.events e on e.id = q.entity_id and e.duplicate_of_id is null
where q.status = 'rejected'
  and q.reviewed_by is null
  and q.reason = 'Source evidence requires review'
  and (
    (u.slug = 'cruise' and exists (select 1 from public.cruise_sailings c where c.event_id = e.id))
    or (u.slug = 'tour' and exists (select 1 from public.tour_departures t
                                    where t.event_id = e.id and t.tour_type = 'group_trip'))
  );

update public.tag_suggestions q
set status = 'superseded',
    reviewed_at = now(),
    reason = q.reason || ' (superseded by migration 99991797769959: the tag follows from section membership)'
from _machine_rejections r
where q.id = r.id;

do $tags$
declare v_prior text := coalesce(current_setting('app.entity_tag_mode', true), '');
begin
  perform set_config('app.entity_tag_mode', 'legacy', true);
  update public.events e set tags = (
      select array_agg(distinct x) from unnest(coalesce(e.tags, '{}') || n.add) x)
  from (
    select r.entity_id, array_agg(distinct r.slug) add
    from _machine_rejections r
    group by r.entity_id
  ) n
  where e.id = n.entity_id and not (coalesce(e.tags, '{}') @> n.add);
  perform set_config('app.entity_tag_mode', v_prior, true);
end
$tags$;

-- Postconditions: every sailing and group trip carries its section tag unless
-- a person rejected it.
do $verify$
declare v_bad int;
begin
  select count(*) into v_bad from public.events e join public.cruise_sailings c on c.event_id = e.id
  where e.duplicate_of_id is null and not ('cruise' = any(coalesce(e.tags, '{}')))
    and not exists (select 1 from public.tag_suggestions q join public.unified_tags u on u.id = q.tag_id
                    where q.entity_id = e.id and u.slug = 'cruise' and q.status = 'rejected'
                      and q.reviewed_by is not null);
  if v_bad > 0 then raise exception 'cruise sailings without the cruise tag: %', v_bad; end if;

  select count(*) into v_bad from public.events e join public.tour_departures t on t.event_id = e.id
  where e.duplicate_of_id is null and t.tour_type = 'group_trip'
    and not ('tour' = any(coalesce(e.tags, '{}')))
    and not exists (select 1 from public.tag_suggestions q join public.unified_tags u on u.id = q.tag_id
                    where q.entity_id = e.id and u.slug = 'tour' and q.status = 'rejected'
                      and q.reviewed_by is not null);
  if v_bad > 0 then raise exception 'group trips without the tour tag: %', v_bad; end if;
end
$verify$;
commit;
