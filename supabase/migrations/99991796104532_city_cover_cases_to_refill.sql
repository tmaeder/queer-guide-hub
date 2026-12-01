-- City cover findings belong to the refill job, not to a person.
--
-- CITY_IMAGE_FLAGGED / CITY_IMAGE_REUSED sat in "Needs you" (33 cases, 2026-12-01) as
-- 'safety' only because their source is read-risk safety wholesale. Approving one cannot
-- fix it: the finding stays until the cover changes. backfill-cities-images now takes
-- flagged covers first (#6057) and fills from the city's own Wikipedia photo (#6054);
-- 15 of 24 flagged covers were replaced in its first run. So:
--   1. admin_review_human_reason returns null for these two review types (machine work).
--   2. Reused covers are flagged, so the refill replaces them too (a shared stock photo
--      is not this city). The flag only hides the cover until a replacement lands.
-- Patched from the live definition with an exactly-once anchor.
set local lock_timeout='5s';

do $patch$
declare s text;
 a text := $a$  when coalesce(p_read_risk, '') = 'safety' then 'safety'$a$;
 b text := $a$  when coalesce(p_item->'meta'->>'review_type', '') in ('CITY_IMAGE_FLAGGED','CITY_IMAGE_REUSED') then null
  when coalesce(p_read_risk, '') = 'safety' then 'safety'$a$;
begin
 s := pg_get_functiondef('api_private.admin_review_human_reason(text[],jsonb,text,text,boolean)'::regprocedure);
 if (length(s)-length(replace(s,a,'')))/length(a) <> 1 then raise exception 'human reason anchor changed'; end if;
 execute replace(s, a, b);
end $patch$;

update public.cities c set image_flagged = true, updated_at = now()
 from public.review_queue q
 where q.entity_type = 'city' and q.entity_id = c.id and q.review_type = 'CITY_IMAGE_REUSED' and q.status = 'pending'
   and not c.image_flagged;

do $verify$ begin
 if api_private.admin_review_human_reason(array['general-review'], '{"meta":{"review_type":"CITY_IMAGE_FLAGGED"}}'::jsonb, 'safety', 'blocked', false) is not null then
  raise exception 'city cover findings still reach a person'; end if;
 if api_private.admin_review_human_reason(array['general-review'], '{"meta":{"review_type":"CITY_DESCRIPTION_REUSED"}}'::jsonb, 'safety', 'blocked', false) is distinct from 'safety' then
  raise exception 'other safety findings no longer reach a person'; end if;
end $verify$;
