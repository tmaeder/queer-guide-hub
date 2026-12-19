-- Let content_identity_audit report healthy when the data is healthy.
--
-- The automation itself is running again (99991797618775 moved it to hourly
-- with a 120s timeout; the two checks that timed out at 45s measure 15-42s).
-- It still could never clear its open data_ops_alert, for two reasons:
--
-- 1. broken_venue_redirects (619) and broken_event_redirects (234) counted
--    every redirect whose target row is itself merged. Those are not broken:
--    since 99991797628124's companion change the edge resolver follows
--    duplicate_of_id up to 5 hops, so each lands on the live row in one 301.
--    The checks now count what is actually broken: a redirect that reaches no
--    live row within the same 5 hops. Measured on prod 2026-12-19: 0 of 114,798
--    venue and 0 of 1,979 event redirects.
--
-- 2. stale_cache_entries (21): cache rows for venues archived after the cache
--    was built. Archiving does drop the row (checked on prod); these were left
--    by an earlier race and they are not harmless, because the dedup sweep
--    reads the cache, so archived venues stayed merge candidates. Deleted here.
--
-- sources_on_merged_records and events_on_merged_venues are fixed by
-- 99991797665187 (venue sources, drained 2026-12-19), 99991797668862 (event
-- sources) and 99991797671582 (events on merged venues); the audit picks the
-- new values up as its hourly rotation reaches each check.

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_content_identity_audit()'::regprocedure);
  v_old_v text := $a$when 'broken_venue_redirects' then (select count(*) from public.venue_slug_redirects r left join public.venues v on v.id=r.venue_id where v.id is null or v.duplicate_of_id is not null)$a$;
  v_new_v text := $a$when 'broken_venue_redirects' then (with recursive c as (select r.old_slug, r.venue_id id, 0 hop from public.venue_slug_redirects r union all select c.old_slug, v.duplicate_of_id, c.hop+1 from c join public.venues v on v.id=c.id where v.duplicate_of_id is not null and c.hop<5) select count(*) from public.venue_slug_redirects r where not exists (select 1 from c join public.venues v on v.id=c.id where c.old_slug=r.old_slug and v.duplicate_of_id is null))$a$;
  v_old_e text := $a$when 'broken_event_redirects' then (select count(*) from public.event_slug_redirects r left join public.events e on e.id=r.event_id where e.id is null or e.duplicate_of_id is not null)$a$;
  v_new_e text := $a$when 'broken_event_redirects' then (with recursive c as (select r.old_slug, r.event_id id, 0 hop from public.event_slug_redirects r union all select c.old_slug, e.duplicate_of_id, c.hop+1 from c join public.events e on e.id=c.id where e.duplicate_of_id is not null and c.hop<5) select count(*) from public.event_slug_redirects r where not exists (select 1 from c join public.events e on e.id=c.id where c.old_slug=r.old_slug and e.duplicate_of_id is null))$a$;
begin
  if position(v_new_v in v_src) = 0 then
    if (length(v_src) - length(replace(v_src, v_old_v, ''))) / length(v_old_v) <> 1 then
      raise exception 'run_content_identity_audit: broken_venue_redirects check not found exactly once';
    end if;
    v_src := replace(v_src, v_old_v, v_new_v);
  end if;
  if position(v_new_e in v_src) = 0 then
    if (length(v_src) - length(replace(v_src, v_old_e, ''))) / length(v_old_e) <> 1 then
      raise exception 'run_content_identity_audit: broken_event_redirects check not found exactly once';
    end if;
    v_src := replace(v_src, v_old_e, v_new_e);
  end if;
  execute v_src;
end
$patch$;

delete from api_private.content_identity_cache i
using public.venues v
where i.entity_type = 'venue' and v.id = i.entity_id
  and (v.duplicate_of_id is not null or v.closed_at is not null or v.review_status = 'archived');

delete from api_private.content_identity_cache i
using public.events e
where i.entity_type = 'event' and e.id = i.entity_id
  and (e.duplicate_of_id is not null or e.review_status = 'archived' or e.status = 'archived');

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.run_content_identity_audit()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('where v.id is null or v.duplicate_of_id is not null' in v_src) > 0
     or position('where e.id is null or e.duplicate_of_id is not null' in v_src) > 0 then
    raise exception 'P1 failed: an audit redirect check still counts resolvable redirects';
  end if;
  if position('select c.old_slug, v.duplicate_of_id, c.hop+1' in v_src) = 0
     or position('select c.old_slug, e.duplicate_of_id, c.hop+1' in v_src) = 0 then
    raise exception 'P2 failed: an audit redirect check lost its chain walk';
  end if;
end
$verify$;
