-- Venue cover photos become reviewable (2026-11-30).
--
-- `venue-imagery` queues real photographs of a specific venue (Wikimedia
-- Commons near the venue, or the venue's own og:image) as
-- entity_review_queue rows with field='cover_photo'. Without a registry row,
-- approve_entity_review raises `unsupported review field`, and without an
-- apply arm nothing could write the photo. This adds both.
--
-- The `venue_cover` arm puts the approved photo FIRST in `venues.images` (the
-- card and the detail page read images[1]) and links the asset as the venue's
-- cover, which is where its licence and photographer credit live. It refuses
-- a venue that has since become a cruising area, a toilet or safety-gated:
-- the generator excludes those, but a category or country can change between
-- proposal and approval.
--
-- Not batchable: every venue photo is approved by a human reading it.

set local lock_timeout = '5s';

-- 1. Vocabulary.
alter table public.review_field_registry drop constraint if exists review_field_registry_apply_mode_check;
alter table public.review_field_registry add constraint review_field_registry_apply_mode_check
  check (apply_mode = any (array['text', 'text_truncated', 'text_required', 'int_clamped',
    'text_array_union', 'jsonb_array_to_text_array', 'geo_latlng', 'jsonb_shallow_merge',
    'tag_image', 'venue_cover']));

-- 2. The apply arm, patched in front of the final ELSE.
do $$
declare
  v_src text := pg_get_functiondef('public._apply_review_value(review_field_registry,uuid,jsonb)'::regprocedure);
  v_code text := regexp_replace(pg_get_functiondef('public._apply_review_value(review_field_registry,uuid,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_from text := E'  else\n    raise exception ''unsupported apply mode: %'', p_reg.apply_mode';
begin
  if position('when ''venue_cover'' then' in v_code) > 0 then
    raise notice 'venue_cover arm already present; skipping';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception '_apply_review_value anchor not found exactly once';
  end if;
  execute replace(v_src, v_from,
    E'  when ''venue_cover'' then\n' ||
    E'    v_val := coalesce(v_val, p_proposed);\n' ||
    E'    if nullif(btrim(coalesce(v_val->>''url'', '''')), '''') is null then\n' ||
    E'      raise exception ''proposed venue photo has no url (field %)'', p_reg.field\n' ||
    E'        using errcode = ''22023'';\n' ||
    E'    end if;\n' ||
    E'    if exists (select 1 from public.venues v where v.id = p_entity_id\n' ||
    E'                and (v.category in (''cruising'', ''toilet'') or v.safety_gated)) then\n' ||
    E'      raise exception ''venue % may not carry a photo (cruising, toilet or safety-gated)'', p_entity_id\n' ||
    E'        using errcode = ''22023'';\n' ||
    E'    end if;\n' ||
    E'    execute format(\n' ||
    E'      ''update public.%I set images = array_prepend($1->>''''url'''', ''\n' ||
    E'      ''  array_remove(coalesce(images, ''''{}''''::text[]), $1->>''''url'''')) %s where id = $2'',\n' ||
    E'      p_reg.target_table, v_extra)\n' ||
    E'      using v_val, p_entity_id;\n' ||
    E'    if nullif(btrim(coalesce(v_val->>''asset_id'', '''')), '''') is not null then\n' ||
    E'      insert into public.image_asset_links (asset_id, entity_type, entity_id, role)\n' ||
    E'      values ((v_val->>''asset_id'')::uuid, ''venue'', p_entity_id, ''cover'')\n' ||
    E'      on conflict do nothing;\n' ||
    E'    end if;\n\n' || v_from);
end $$;

-- 3. The review field.
insert into public.review_field_registry
  (entity_type, field, label, active, batchable, risk_gate, value_key, apply_args, apply_mode, target_table, target_column)
values
  ('venue', 'cover_photo', 'Venue photo', true, false, null, 'value', '{}'::jsonb, 'venue_cover', 'venues', null)
on conflict do nothing;

-- Postconditions.
do $$
begin
  if position('when ''venue_cover'' then' in regexp_replace(pg_get_functiondef('public._apply_review_value(review_field_registry,uuid,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1: _apply_review_value has no venue_cover arm';
  end if;
  if not exists (select 1 from public.review_field_registry
                  where entity_type = 'venue' and field = 'cover_photo'
                    and apply_mode = 'venue_cover' and active and not batchable) then
    raise exception 'P2: venue.cover_photo registry row missing or batchable';
  end if;
end $$;
