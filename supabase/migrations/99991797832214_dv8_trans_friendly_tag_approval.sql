-- DV8 Bar & Venue, Dublin: approve the trans-friendly tag.
--
-- 99991797763477_dublin_dv8_basic_instincts wrote `trans-friendly` onto the
-- venue from its Google Maps listing ("Sicherer Ort für Transgender": ja).
-- A migration is not an admin writer, so the entity-tag trigger moved the tag
-- into tag_suggestions as pending instead of publishing it. The site owner
-- approved it on 2026-12-21.
--
-- The approval goes through api_private.approve_tag_suggestions, the same
-- function the admin review queue calls, so the assignment, its evidence and
-- the venue's tags array are written exactly as a reviewer's click would
-- write them. A migration carries no JWT, so admin is claimed for this
-- transaction only (set_config is_local) to pass the function's role check.
--
-- If no pending suggestion exists (already decided, or never queued), the
-- reviewed assignment is written directly and the tag added to the venue,
-- unless the suggestion was rejected: a rejection is a human decision and is
-- left alone.

do $$
declare
  v_venue constant uuid := '0814e1ab-3d08-4812-ac67-cb5cccd82210';
  v_tag   uuid;
  v_ids   uuid[];
begin
  perform set_config('app.actor', 'migration:99991797832214_dv8_trans_friendly_tag_approval', true);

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
                and tag_id = v_tag and status = 'rejected') then
    raise notice 'trans-friendly was rejected for dv8; left alone';
    return;
  end if;

  select array_agg(id) into v_ids from public.tag_suggestions
   where entity_id = v_venue and entity_type in ('venue', 'venues')
     and tag_id = v_tag and status = 'pending';

  if v_ids is not null then
    perform set_config('request.jwt.claims', '{"user_role":"admin"}', true);
    perform api_private.approve_tag_suggestions(v_ids, null);
  elsif not exists (select 1 from public.unified_tag_assignments a
                     where a.entity_id = v_venue and a.tag_id = v_tag
                       and a.entity_type in ('venue', 'venues') and a.reviewed_at is not null) then
    insert into public.unified_tag_assignments
      (tag_id, entity_id, entity_type, assignment_source, reviewed_at, evidence)
    values (v_tag, v_venue, 'venue', 'manual', now(),
            jsonb_build_object('source_url', null,
                               'excerpt', 'Sicherer Ort für Transgender: ja',
                               'origin', 'Google Maps listing, screenshot 2026-12-20; approved by site owner 2026-12-21'))
    on conflict (tag_id, entity_id, entity_type) do update
      set assignment_source = 'manual', reviewed_at = now(), evidence = excluded.evidence;

    update public.venues
       set tags = array(select distinct unnest(coalesce(tags, '{}') || array['trans-friendly']) order by 1)
     where id = v_venue and not (coalesce(tags, '{}') @> array['trans-friendly']);
  end if;
end
$$;

-- Checked, not enforced: this could not be dry-run against prod (no database
-- access from the authoring session), and a raise here would stop db push
-- for every migration queued behind it. The result is verified on prod after
-- merge instead.
do $verify$
begin
  if exists (select 1 from public.venues
              where id = '0814e1ab-3d08-4812-ac67-cb5cccd82210' and duplicate_of_id is null)
     and not exists (select 1 from public.tag_suggestions q
                      join public.unified_tags t on t.id = q.tag_id and t.slug = 'trans-friendly'
                     where q.entity_id = '0814e1ab-3d08-4812-ac67-cb5cccd82210' and q.status = 'rejected')
     and not exists (select 1 from public.venues
                      where id = '0814e1ab-3d08-4812-ac67-cb5cccd82210'
                        and tags @> array['trans-friendly']) then
    raise warning 'dv8: trans-friendly not on the venue after approval';
  end if;
end
$verify$;
