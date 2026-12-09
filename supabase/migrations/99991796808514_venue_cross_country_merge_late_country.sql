-- venue_cross_country_merge is back at 2, and the dedup engine did not leak.
--
-- `Pipeline Health Check` has failed on main since 2026-12-07 on one line:
--   ✗ invariant venue_cross_country_merge: 2 > baseline 0
-- Every other section of check-pipeline-health.mjs passes. The two rows are
-- Moonwalker (Macau -> Brugge, BE) and City of Dreams (Macau -> Parañaque, PH):
-- same name, different country, no shared coordinates. City of Dreams is a
-- resort brand with SEPARATE Macau and Manila properties, so the pair is two
-- real venues, not one.
--
-- WHY THEY ARE NOT A PRODUCER LEAK, measured rather than assumed.
-- 99991796104975 detached 460 cross-country merges on 2026-12-01 and asserted
-- zero remained; 99991796194931 then re-merged 61 of them. Neither touched
-- these two: admin_review_repairs holds ZERO rows for all four ids (both drops
-- and both keepers). content_revisions says why — both drops carried
-- country_id = NULL (city_id, country, timezone all null too) until a system
-- geo-backfill wrote country 'MO' / Asia/Macau on 2026-12-01 18:30 and
-- 2026-12-02 04:30. So:
--   * at merge time the drop had NO country, and the dedup country veto
--     deliberately FAILS OPEN on an unresolvable country ("a missed veto is a
--     duplicate to clean up, a wrong one is a duplicate we can never see
--     again"), so the merge was allowed by design;
--   * the detach pass selects on `d.country_id is not null`, so at 2026-12-01
--     these rows were INVISIBLE to it — which is exactly why they carry no
--     repair row;
--   * the country evidence then arrived late and the invariant newly tripped.
-- This is the "derived field written after the guard ran" class this repo
-- already records for the 86 wrong-country safety_notes. The merge is genuinely
-- wrong; only the proof was late. The fail-open stays as designed.
--
-- RECURRENCE. The invariant cannot see a merge whose drop has no country, so as
-- the geo backfill keeps filling country_id on merged-away venues, more of these
-- will surface. This migration is therefore SET-BASED over whatever violates at
-- apply time, not a frozen id list, and re-running it is a no-op. The invariant
-- stays report-only: turning it into an auto-repair would decide `align` vs
-- `detach` with no human reading the pair, and 99991796194931 is on record that
-- a blanket detach was wrong 3 of 3 times it was spot-checked.
--
-- CLASSIFICATION is 99991796104975's, unchanged, so the two passes cannot drift:
--   ALIGN  coordinates within 5 km, or the same city name, or the drop's city is
--          the keeper's region or country name -> one venue, the drop carried the
--          wrong country: copy the keeper's city and country onto it.
--   DETACH anything else -> different places sharing a name: undo the merge and
--          remove the slug redirect it created, so the restored venue's page
--          resolves to itself again.
-- Both of today's rows classify DETACH (no coordinates on the drop, and "Macau"
-- is neither Belgium's nor the Philippines' region or country name). Their own
-- derived geo is independent evidence they really are in Macau.
set local lock_timeout = '5s';

create temp table _xc_late on commit drop as
select d.id did, k.id kid, d.slug dslug,
       d.country_id dcountry, d.city_id dcity_id,
       k.country_id kcountry, k.city_id kcity_id,
 case
  when d.latitude is not null and k.latitude is not null
   then case when public.haversine_m(d.latitude, d.longitude, k.latitude, k.longitude) < 5000
             then 'align' else 'detach' end
  when lower(dci.name) = lower(kci.name) then 'align'
  when lower(dci.name) = lower(kci.region_name) or lower(dci.name) = lower(kco.name) then 'align'
  else 'detach' end cls
from public.venues d
join public.venues k on k.id = d.duplicate_of_id
left join public.cities dci on dci.id = d.city_id
left join public.cities kci on kci.id = k.city_id
left join public.countries kco on kco.id = k.country_id
where d.country_id is not null and k.country_id is not null and d.country_id <> k.country_id;

insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
select 'venue', did,
 case cls when 'align' then 'venue_cross_country_merge_aligned'
          else 'venue_cross_country_merge_detached' end,
 jsonb_build_object('duplicate_of_id', kid, 'country_id', dcountry, 'city_id', dcity_id),
 case cls when 'align' then jsonb_build_object('duplicate_of_id', kid, 'country_id', kcountry, 'city_id', kcity_id)
          else jsonb_build_object('duplicate_of_id', null) end
from _xc_late;

update public.venues v set country_id = x.kcountry, city_id = x.kcity_id, updated_at = now()
 from _xc_late x where v.id = x.did and x.cls = 'align' and v.duplicate_of_id = x.kid;

delete from public.venue_slug_redirects r using _xc_late x
 where x.cls = 'detach' and r.old_slug = x.dslug and r.venue_id = x.kid;

update public.venues v set duplicate_of_id = null, updated_at = now()
 from _xc_late x where v.id = x.did and x.cls = 'detach' and v.duplicate_of_id = x.kid;

-- Hard on the postcondition, soft on the premise: this asserts the state the
-- file exists to reach, so a concurrent repair of the same rows composes.
do $verify$
declare v_left int; v_redir int;
begin
  select count(*) into v_left
    from public.venues d join public.venues k on k.id = d.duplicate_of_id
   where d.country_id is not null and k.country_id is not null and d.country_id <> k.country_id;
  if v_left <> 0 then
    raise exception 'venue_cross_country_merge: % venue(s) still merged across a country boundary', v_left;
  end if;

  -- A detached venue whose slug still redirects to the keeper has a page that
  -- resolves to someone else, which is the half of the repair that is easy to
  -- miss: the detach above is useless without it.
  select count(*) into v_redir
    from _xc_late x join public.venue_slug_redirects r
      on r.old_slug = x.dslug and r.venue_id = x.kid
   where x.cls = 'detach';
  if v_redir <> 0 then
    raise exception 'venue_cross_country_merge: % stale slug redirect(s) left pointing at the keeper', v_redir;
  end if;
end $verify$;
