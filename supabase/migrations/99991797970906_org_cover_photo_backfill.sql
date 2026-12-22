-- Organization cover photos from the organization's own website (2026-12-22).
--
-- Measured: 2,383 active, ungated organizations that are not venue
-- identities have a website and no cover_image_url or images, and nothing
-- wrote organizations.cover_image_url. venue-imagery's website tier (the
-- source this copies) was human-approved 198 of 201 times.
--
-- org-imagery proposes; a human approves in the Review workspace
-- (quality-other -> approve_entity_review -> _apply_review_value). Nothing
-- here publishes on its own.

-- 1. Apply arm. Patched into the live function with an exactly-once anchor
--    rather than restated, so arms added elsewhere are kept.
alter table public.review_field_registry drop constraint review_field_registry_apply_mode_check;
alter table public.review_field_registry add constraint review_field_registry_apply_mode_check
  check (apply_mode = any (array['text','text_truncated','text_required','int_clamped','text_array_union',
    'jsonb_array_to_text_array','geo_latlng','jsonb_shallow_merge','tag_image','venue_cover','org_cover']));

do $patch$
declare
  v_src text := pg_get_functiondef('public._apply_review_value(public.review_field_registry, uuid, jsonb)'::regprocedure);
  v_anchor text := E'\n  else\n    raise exception ''unsupported apply mode: %''';
  v_arm text := $arm$

  -- Organization cover. Same shape as venue_cover, but the photo replaces
  -- cover_image_url (one column, not an array) and a safety-gated, merged or
  -- venue-identity organization never takes one.
  when 'org_cover' then
    v_val := coalesce(v_val, p_proposed);
    if nullif(btrim(coalesce(v_val->>'url', '')), '') is null then
      raise exception 'proposed organization photo has no url (field %)', p_reg.field
        using errcode = '22023';
    end if;
    if exists (select 1 from public.organizations o where o.id = p_entity_id
                and (coalesce(o.safety_gated, false) or o.duplicate_of_id is not null
                     or (o.primary_venue_id is not null and coalesce(o.roles, '{}') = '{venue}'))) then
      raise exception 'organization % may not carry a cover photo (safety-gated, merged or a venue identity)', p_entity_id
        using errcode = '22023';
    end if;
    update public.organizations set cover_image_url = v_val->>'url' where id = p_entity_id;
    if nullif(btrim(coalesce(v_val->>'asset_id', '')), '') is not null then
      insert into public.image_asset_links (asset_id, entity_type, entity_id, role)
      values ((v_val->>'asset_id')::uuid, 'organization', p_entity_id, 'cover')
      on conflict do nothing;
    end if;
$arm$;
begin
  if position('when ''org_cover''' in regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise notice 'org_cover arm already present';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception '_apply_review_value: anchor not found exactly once';
  end if;
  execute replace(v_src, v_anchor, v_arm || v_anchor);
end
$patch$;

insert into public.review_field_registry
  (entity_type, field, label, target_table, target_column, apply_mode, value_key, apply_args, active, batchable, risk_gate)
values ('organization', 'cover_photo', 'Organization photo', 'organizations', null, 'org_cover', 'value', '{}'::jsonb, true, false, null)
on conflict (entity_type, field) do nothing;

-- 2. Work list memory. Kept off organizations: every UPDATE there can reindex.
create table if not exists public.org_imagery_attempts (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  decision text not null,
  why text,
  attempted_at timestamptz not null default now()
);
alter table public.org_imagery_attempts enable row level security;
revoke all on public.org_imagery_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.org_imagery_attempts to service_role;
comment on table public.org_imagery_attempts is
  'org-imagery: last attempt per organization. Refusals wait 90 days, errors 1 day, before it is offered again.';

create or replace function public.org_imagery_candidates(p_limit integer)
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $$
  select o.id
  from public.organizations o
  left join public.org_imagery_attempts a on a.organization_id = o.id
  where o.duplicate_of_id is null
    and o.status = 'active'
    and not coalesce(o.safety_gated, false)
    and not (o.primary_venue_id is not null and coalesce(o.roles, '{}') = '{venue}')
    and nullif(btrim(o.website), '') is not null
    and nullif(btrim(o.cover_image_url), '') is null
    and (o.images is null or cardinality(o.images) = 0)
    and (a.organization_id is null
         or a.attempted_at < now() - case when a.decision = 'error' then interval '1 day' else interval '90 days' end)
    and not exists (select 1 from public.entity_review_queue q
                    where q.entity_type = 'organization' and q.entity_id = o.id
                      and q.field = 'cover_photo' and q.status = 'open')
  order by a.attempted_at nulls first, o.id
  limit least(greatest(coalesce(p_limit, 1), 1), 50)
$$;
revoke all on function public.org_imagery_candidates(integer) from public, anon, authenticated;
grant execute on function public.org_imagery_candidates(integer) to service_role;

-- 3. Hourly on the job runtime, like venue_imagery_website.
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Organization photos from their websites', 'org_imagery_website',
  jsonb_build_object(
    'type', 'cron',
    'command', 'select public.job_enqueue_automation(''org_imagery_website'')',
    'jobname', 'org_imagery_website',
    'job', jsonb_build_object(
      'kind', 'invoke_function',
      'function', 'org-imagery',
      'body', jsonb_build_object('batch_size', 15),
      'timeout_ms', 250000)),
  true, '{"type":"schedule"}'::jsonb, '43 * * * *', '[]'::jsonb, 'system',
  'Hourly: proposes the og:image of an organization''s own website as its cover photo (no people, reviewed in the Review workspace).',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'org_imagery_website') then
    perform cron.schedule('org_imagery_website', '43 * * * *',
      $cmd$select public.job_enqueue_automation('org_imagery_website')$cmd$);
  end if;
end
$cron$;

do $verify$
begin
  if position('when ''org_cover''' in regexp_replace(pg_get_functiondef('public._apply_review_value(public.review_field_registry, uuid, jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'org cover: apply arm missing';
  end if;
  if not exists (select 1 from public.review_field_registry
                 where entity_type = 'organization' and field = 'cover_photo' and apply_mode = 'org_cover' and active and not batchable) then
    raise exception 'org cover: registry row missing or batchable';
  end if;
  if not exists (select 1 from cron.job where jobname = 'org_imagery_website' and active) then
    raise exception 'org cover: no active org_imagery_website cron';
  end if;
  if has_function_privilege('anon', 'public.org_imagery_candidates(integer)', 'execute') then
    raise exception 'org cover: candidates function reachable by anon';
  end if;
end
$verify$;
