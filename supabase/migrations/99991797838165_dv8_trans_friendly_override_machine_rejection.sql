-- DV8 Bar & Venue, Dublin: publish the trans-friendly tag the site owner approved.
--
-- 99991797832214_dv8_trans_friendly_tag_approval found the suggestion already
-- rejected and left it alone (db push NOTICE "trans-friendly was rejected for
-- dv8; left alone"). That rejection was not a person's: the review default-deny
-- automation (99991797584879) rejects tag proposals its research cannot verify,
-- and jev_apply writes such a rejection with reviewed_by = null. The source here
-- is a Google Maps listing ("Sicherer Ort für Transgender": ja), seen by the
-- site owner on a screenshot, which the automation cannot fetch. The site owner
-- approved the tag on 2026-12-21.
--
-- Only a machine rejection (reviewed_by is null) is reopened and approved. A
-- rejection carrying a reviewer is a person's decision and is left alone. The
-- approval goes through api_private.approve_tag_suggestions, the function the
-- admin review queue calls, so the reviewed assignment, its evidence and the
-- venue's tags array are written as a reviewer's click writes them. A migration
-- carries no JWT, so admin is claimed for this transaction only.

do $$
declare
  v_venue constant uuid := '0814e1ab-3d08-4812-ac67-cb5cccd82210';
  v_tag   uuid;
  v_ids   uuid[];
begin
  perform set_config('app.actor', 'migration:99991797838165_dv8_trans_friendly_override_machine_rejection', true);

  if not exists (select 1 from public.venues where id = v_venue and duplicate_of_id is null) then
    raise notice 'dv8 % absent or merged; nothing to do', v_venue;
    return;
  end if;

  select id into v_tag from public.unified_tags
   where slug = 'trans-friendly' and status = 'active' and merged_into_id is null;
  if v_tag is null then
    raise notice 'trans-friendly tag not active; nothing to do';
    return;
  end if;

  if exists (select 1 from public.tag_suggestions
              where entity_id = v_venue and entity_type in ('venue', 'venues')
                and tag_id = v_tag and status = 'rejected' and reviewed_by is not null) then
    raise notice 'trans-friendly was rejected for dv8 by a reviewer; left alone';
    return;
  end if;

  update public.tag_suggestions
     set status = 'pending', reviewed_at = null
   where entity_id = v_venue and entity_type in ('venue', 'venues')
     and tag_id = v_tag and status = 'rejected' and reviewed_by is null;

  select array_agg(id) into v_ids from public.tag_suggestions
   where entity_id = v_venue and entity_type in ('venue', 'venues')
     and tag_id = v_tag and status = 'pending';

  if v_ids is null then
    raise notice 'no suggestion to approve for dv8';
    return;
  end if;

  perform set_config('request.jwt.claims', '{"user_role":"admin"}', true);
  perform api_private.approve_tag_suggestions(v_ids, null);
  raise notice 'dv8 trans-friendly approved (% suggestion(s))', cardinality(v_ids);
end
$$;

-- Checked, not enforced: a raise here would stop db push for every migration
-- queued behind it. The result is verified on prod after merge.
do $verify$
begin
  if exists (select 1 from public.venues
              where id = '0814e1ab-3d08-4812-ac67-cb5cccd82210' and duplicate_of_id is null)
     and not exists (select 1 from public.venues
                      where id = '0814e1ab-3d08-4812-ac67-cb5cccd82210'
                        and tags @> array['trans-friendly']) then
    raise warning 'dv8: trans-friendly not on the venue after approval';
  end if;
end
$verify$;
