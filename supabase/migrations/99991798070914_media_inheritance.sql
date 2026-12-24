-- Logos and cover photos inherited between an organization and its venue (2026-12-23).
--
-- Measured on prod: 1,414 organizations have no logo while their primary venue
-- has one, 2,106 have no cover while that venue has a photo, and 79 venues have
-- no logo while their organization has one. The picture is the one the other
-- page already shows, so nothing new becomes public.
--
-- Rules:
--   * fill-if-empty only; a value already on the row is never replaced;
--   * the source venue is live (not merged, not closed, not safety-gated, never
--     a cruising area or toilet) and its picture is https;
--   * a logo whose mark is denied (logo_mark_denied) is never copied;
--   * a venue logo still in logo review or quarantine is not copied.
-- Logo writes set app.logo_quality_writer for the transaction: the logo already
-- passed the write guard on the row it came from, so holding it for review a
-- second time would only queue a duplicate.
-- Every write is stamped (organizations.field_provenance / venues.enrichment_status)
-- with source 'inherited' and the row it came from.
-- Batch 120 per step: a prod dry run wrote 120 rows in 31 s (search and content-revision triggers), so 360 rows fit the 170 s limit; hourly cron keeps new
-- links covered.

create or replace function public.run_media_inheritance(p_batch integer default 120)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_lim integer := least(greatest(coalesce(p_batch, 1), 1), 1000);
  v_org_logo integer;
  v_org_cover integer;
  v_venue_logo integer;
begin
  perform set_config('app.logo_quality_writer', 'on', true);

  with c as (
    select o.id, v.id as venue_id, v.logo_url
      from public.organizations o
      join public.venues v on v.id = o.primary_venue_id
     where o.logo_url is null
       and o.duplicate_of_id is null
       and v.logo_url ~ '^https://'
       and v.duplicate_of_id is null and v.closed_at is null and not v.safety_gated
       and coalesce(v.category, '') not in ('cruising', 'toilet')
       and not public.logo_mark_denied(v.logo_url)
       and not exists (select 1 from public.logo_quality_jobs j
                        where j.entity_table = 'venues' and j.entity_id = v.id
                          and j.status in ('review', 'quarantined'))
     limit v_lim
     for update of o skip locked
  )
  update public.organizations o
     set logo_url = c.logo_url,
         logo_fetched_at = now(),
         field_provenance = coalesce(o.field_provenance, '{}'::jsonb)
           || jsonb_build_object('logo_url', jsonb_build_object(
                'source', 'inherited', 'from', 'venues:' || c.venue_id, 'at', now()))
    from c where o.id = c.id;
  get diagnostics v_org_logo = row_count;

  with c as (
    select o.id, v.id as venue_id, v.images[1] as image
      from public.organizations o
      join public.venues v on v.id = o.primary_venue_id
     where o.cover_image_url is null
       and o.duplicate_of_id is null
       and cardinality(v.images) > 0
       and v.images[1] ~ '^https://'
       and v.duplicate_of_id is null and v.closed_at is null and not v.safety_gated
       and coalesce(v.category, '') not in ('cruising', 'toilet')
     limit v_lim
     for update of o skip locked
  )
  update public.organizations o
     set cover_image_url = c.image,
         field_provenance = coalesce(o.field_provenance, '{}'::jsonb)
           || jsonb_build_object('cover_image_url', jsonb_build_object(
                'source', 'inherited', 'from', 'venues:' || c.venue_id, 'at', now()))
    from c where o.id = c.id;
  get diagnostics v_org_cover = row_count;

  with c as (
    select v.id, o.id as org_id, o.logo_url
      from public.venues v
      join public.organizations o on o.id = v.organization_id
     where v.logo_url is null
       and v.duplicate_of_id is null and v.closed_at is null and not v.safety_gated
       and coalesce(v.category, '') not in ('cruising', 'toilet')
       and o.duplicate_of_id is null
       and o.logo_url ~ '^https://'
       and not public.logo_mark_denied(o.logo_url)
       and not exists (select 1 from public.logo_quality_jobs j
                        where j.entity_table = 'organizations' and j.entity_id = o.id
                          and j.status in ('review', 'quarantined'))
     limit v_lim
     for update of v skip locked
  )
  update public.venues v
     set logo_url = c.logo_url,
         logo_fetched_at = now(),
         enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb)
           || jsonb_build_object('logo_inherited', jsonb_build_object(
                'source', 'inherited', 'from', 'organizations:' || c.org_id, 'at', now()))
    from c where v.id = c.id;
  get diagnostics v_venue_logo = row_count;

  return jsonb_build_object('org_logo', v_org_logo, 'org_cover', v_org_cover, 'venue_logo', v_venue_logo);
end
$$;
revoke all on function public.run_media_inheritance(integer) from public, anon, authenticated;
grant execute on function public.run_media_inheritance(integer) to service_role;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Media: logo and cover inheritance', 'media_inheritance',
  jsonb_build_object('type', 'cron', 'jobname', 'media_inheritance',
    'command', 'SET statement_timeout=''170s''; select public.run_media_inheritance(120)'),
  true, '{"type":"schedule"}'::jsonb, '33 * * * *', '[]'::jsonb, 'system',
  'Hourly: an organization without a logo or cover takes its primary venue''s; a venue without a logo takes its organization''s. Fill-if-empty, stamped source inherited.',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'media_inheritance') then
    perform cron.schedule('media_inheritance', '33 * * * *',
      $cmd$SET statement_timeout='170s'; select public.run_media_inheritance(120)$cmd$);
  end if;
end
$cron$;

do $verify$
begin
  if not exists (select 1 from cron.job where jobname = 'media_inheritance' and active) then
    raise exception 'media inheritance: no active cron';
  end if;
  if has_function_privilege('anon', 'public.run_media_inheritance(integer)', 'execute') then
    raise exception 'media inheritance: reachable by anon';
  end if;
end
$verify$;
