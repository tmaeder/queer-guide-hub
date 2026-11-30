-- Review autonomy, arm 11: upcoming-event findings with a certain remedy.
--
-- Measured 2026-11-30 (cases tagged risk 'safety', so they would stay with a human):
--   297 IMAGE_PLACEHOLDER on upcoming events. Every one is the same file,
--       .../eventmedia/00000000-0000-0000-0000-000000000000/placeholder.jpg, an
--       importer's stand-in. Remedy: remove the URLs the finding names from
--       events.images (prefer no image to a stand-in) and resolve the finding.
--       The removed URLs are logged in admin_review_repairs.
--    88 CURRENT_URL_MISSING on upcoming events: no current page exists to link.
--       Nothing can be invented; the listing stays valid. Accepted.
-- Safety-gated and merged events are skipped by the recurring arm. A one-shot also
-- strips the same stand-in URL from the 102 events that carry it with no open finding.
set local lock_timeout='5s';

create or replace function api_private.run_review_autonomy_event_upcoming(p_batch integer default 300, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_limit integer := greatest(0, least(1000, coalesce(p_batch,0)));
 v_img integer := 0; v_url integer := 0; v_urls text[]; v_before text[]; v_after jsonb; r record;
begin
 if not pg_try_advisory_xact_lock(hashtext('review_autonomy_event_upcoming')) then return '{"skipped":"already_running"}'; end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;
 for r in select i.* from public.event_quality_issues i join public.events e on e.id=i.event_id
  where i.status='open' and i.reviewed_by is null and i.resolution is null
   and i.issue_code in ('IMAGE_PLACEHOLDER','CURRENT_URL_MISSING')
   and not coalesce(e.safety_gated,false) and e.duplicate_of_id is null
  order by i.id limit v_limit for update of i skip locked
 loop
  if r.issue_code='IMAGE_PLACEHOLDER' then
   select array_agg(u) into v_urls from jsonb_array_elements_text(coalesce(r.evidence->'urls','[]'::jsonb)) u
    where u ~* '/placeholder\.(jpg|jpeg|png|webp)$';
   if v_urls is null then continue; end if;
   v_img := v_img+1;
   if not p_dry_run then
    select images into v_before from public.events where id=r.event_id for update;
    update public.events set images=(select coalesce(array_agg(x order by o),'{}'::text[]) from unnest(images) with ordinality t(x,o) where x <> all(v_urls))
    where id=r.event_id;
    update public.event_quality_issues set status='resolved', resolved_at=now(),
     resolution='auto-autonomy:v1 placeholder image removed from the event (prefer no image to a stand-in).'
    where id=r.id returning to_jsonb(event_quality_issues) into v_after;
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('event',r.event_id,'autonomy_event_placeholder_removed',jsonb_build_object('images',v_before,'issue',to_jsonb(r)),v_after);
   end if;
  else
   v_url := v_url+1;
   if not p_dry_run then
    update public.event_quality_issues set status='accepted', resolved_at=now(),
     resolution='auto-autonomy:v1 no current event page exists to link; listing kept. No URL is invented.'
    where id=r.id returning to_jsonb(event_quality_issues) into v_after;
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('event_quality_issue',r.id,'autonomy_event_url_missing_accepted',to_jsonb(r),v_after);
   end if;
  end if;
  if not p_dry_run then
   update public.event_quality_current set open_issue_codes=array_remove(open_issue_codes,r.issue_code) where event_id=r.event_id;
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'placeholder_removed',v_img,'url_missing_accepted',v_url);
end $fn$;

revoke all on function api_private.run_review_autonomy_event_upcoming(integer,boolean) from public, anon, authenticated;
grant execute on function api_private.run_review_autonomy_event_upcoming(integer,boolean) to service_role;

-- One-shot: the same stand-in file sits on 102 more events with no open finding.
with hit as (
 select id, images from public.events
 where 'https://agwpullzone.b-cdn.net/eventmedia/00000000-0000-0000-0000-000000000000/placeholder.jpg' = any(images)
 for update
), upd as (
 update public.events e set images=array_remove(e.images,
   'https://agwpullzone.b-cdn.net/eventmedia/00000000-0000-0000-0000-000000000000/placeholder.jpg')
 from hit where e.id=hit.id returning e.id, e.images
)
insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
select 'event', hit.id, 'autonomy_event_placeholder_removed', jsonb_build_object('images',hit.images), jsonb_build_object('images',upd.images)
from hit join upd using (id);

select cron.schedule('review_autonomy_event_upcoming', '4-59/10 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy_event_upcoming(300,false);');

do $verify$ begin
 if has_function_privilege('authenticated','api_private.run_review_autonomy_event_upcoming(integer,boolean)','EXECUTE') then
  raise exception 'event upcoming autonomy is client-callable'; end if;
 if (api_private.run_review_autonomy_event_upcoming(5, true)->>'dry_run')::boolean is not true then
  raise exception 'event upcoming autonomy dry run failed'; end if;
end $verify$;
