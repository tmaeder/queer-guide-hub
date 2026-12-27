-- An automatic organisation profile must not outlive or contradict its location.
--
-- Opening an unlinked venue in the CMS called cms_venue_organisation, which
-- created a PUBLISHED organisation and copied the venue's description, tags and
-- target groups into it. Two cases on 2026-12-27: a venue confirmed as closed
-- kept an active company profile, and a description the editor was about to
-- correct (an unsourced claim about staff) existed twice.
--
-- 1. cms_venue_editor_record: opening writes no new profile. It returns the
--    linked organisation, or an unsaved draft. cms_organisation_save creates the
--    profile and applies the location edits in one transaction.
-- 2. cms_venue_organisation_core (backfill, older clients) no longer copies the
--    description, tags or target groups. They are claims about the location and
--    stay there; get_organization shows the location's text when a venue-only
--    profile has none.
-- 3. A trigger on venues keeps an automatic profile in step: closing its only
--    location archives it, reopening restores it, and a still identical copy of
--    the description follows a correction.
--
-- Not affected: claimed organisations, organisations with another role, another
-- open location or another linked business record, and locations that are
-- temporarily closed, relocated or renamed (the business continues).
-- is_defunct is never set here: a closed location does not prove that.

set local lock_timeout = '15s';

create or replace function api_private.venue_identity_candidates(p_venue_id uuid)
returns uuid[] language sql stable security definer set search_path to '' as $function$
  -- Shared domain alone is not identity evidence: name, domain, city and country must agree.
  select array_agg(o.id)
  from public.venues v
  join public.organizations o on o.duplicate_of_id is null
    and lower(btrim(o.name)) = lower(btrim(v.name))
    and public.org_normalize_domain(o.website) = public.org_normalize_domain(v.website)
    and o.city_id = v.city_id and o.country_id = v.country_id
    and (o.status = 'active' or v.review_status = 'archived')
  where v.id = p_venue_id
    and nullif(public.org_normalize_domain(v.website), '') is not null
$function$;

-- True when the profile exists only because of its location(s), at least one is
-- closed for good (or presumed so) and none is still trading.
create or replace function api_private.organisation_closed_with_location(p_org_id uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select exists (
    select 1 from public.organizations o
    where o.id = p_org_id and o.duplicate_of_id is null
      and o.roles <@ array['venue']::text[]
      and coalesce(o.claim_status, 'unclaimed') = 'unclaimed'
      and (o.field_provenance #>> '{identity,source}' = 'unified_location'
        or o.field_provenance #>> '{name,source}' = 'venues_backfill')
      and exists (select 1 from public.venues v
        where v.organization_id = o.id and v.duplicate_of_id is null
          and v.closure_status in ('permanently_closed', 'presumed_closed', 'demolished'))
      and not exists (select 1 from public.venues v
        where v.organization_id = o.id and v.duplicate_of_id is null
          and v.review_status is distinct from 'archived'
          and coalesce(v.closure_status, 'unknown')
            not in ('permanently_closed', 'presumed_closed', 'demolished'))
      -- A merge can leave the link on the merged row while its open survivor has none.
      and not exists (select 1 from public.venues m
        join public.venues v on v.id = m.duplicate_of_id and v.duplicate_of_id is null
        where m.organization_id = o.id and v.organization_id is null
          and v.review_status is distinct from 'archived'
          and coalesce(v.closure_status, 'unknown')
            not in ('permanently_closed', 'presumed_closed', 'demolished'))
      and not exists (select 1 from public.hotels x where x.organization_id = o.id and x.duplicate_of_id is null)
      and not exists (select 1 from public.marketplace_merchants x where x.organization_id = o.id)
      and not exists (select 1 from public.marketplace_brands x where x.organization_id = o.id)
      and not exists (select 1 from public.affiliate_partners x where x.organization_id = o.id)
      and not exists (select 1 from public.news_sources x where x.organization_id = o.id))
$function$;

create or replace function api_private.sync_organisation_closure(p_org_id uuid)
returns void language plpgsql security definer set search_path to '' as $function$
declare
  o public.organizations;
  closed boolean;
  next_status text;
begin
  select * into o from public.organizations where id = p_org_id for update;
  if not found then return; end if;
  closed := api_private.organisation_closed_with_location(p_org_id);
  if closed and o.status = 'active' and not coalesce(o.field_provenance ? 'location_closure', false) then
    next_status := 'archived';
    update public.organizations set status = next_status,
      field_provenance = coalesce(field_provenance, '{}'::jsonb) || jsonb_build_object('location_closure',
        jsonb_build_object('at', now(), 'before_status', o.status))
    where id = p_org_id;
  elsif not closed and o.field_provenance ? 'location_closure' then
    -- Only undo what this function did; a later human status decision stands.
    next_status := case when o.status = 'archived' then 'active' else o.status end;
    update public.organizations set status = next_status,
      field_provenance = field_provenance - 'location_closure'
    where id = p_org_id;
  else
    return;
  end if;
  -- cms_organisation_status_sync skips nested updates, so the editor's workflow
  -- state is written here. Only staff may change it; a closure by someone else
  -- still goes through.
  begin
    update public.cms_content_metadata
      set workflow_state = (case next_status when 'active' then 'published'
        when 'archived' then 'archived' else 'draft' end)::public.cms_workflow_state, updated_at = now()
    where source_table = 'organizations' and source_id = p_org_id
      and workflow_state::text is distinct from (case next_status when 'active' then 'published'
        when 'archived' then 'archived' else 'draft' end);
  exception when insufficient_privilege then null;
  end;
end;
$function$;

create or replace function api_private.organisation_follows_location()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if new.organization_id is null then return null; end if;
  if new.duplicate_of_id is null and nullif(btrim(old.description), '') is not null
     and old.description is distinct from new.description then
    update public.organizations o set description = new.description
    where o.id = new.organization_id and o.duplicate_of_id is null
      and o.primary_venue_id = new.id and o.roles <@ array['venue']::text[]
      and o.description = old.description;
  end if;
  if old.organization_id is distinct from new.organization_id
     or old.closure_status is distinct from new.closure_status
     or old.review_status is distinct from new.review_status
     or old.duplicate_of_id is distinct from new.duplicate_of_id then
    perform api_private.sync_organisation_closure(new.organization_id);
  end if;
  return null;
end;
$function$;

-- closed_at is named because venues_closure_sync derives closure_status from it.
drop trigger if exists zz_organisation_follows_location on public.venues;
create trigger zz_organisation_follows_location
  after update of description, closure_status, closed_at, organization_id, review_status, duplicate_of_id
  on public.venues for each row
  when (new.organization_id is not null and (
    old.description is distinct from new.description
    or old.closure_status is distinct from new.closure_status
    or old.organization_id is distinct from new.organization_id
    or old.review_status is distinct from new.review_status
    or old.duplicate_of_id is distinct from new.duplicate_of_id))
  execute function api_private.organisation_follows_location();

create or replace function public.cms_venue_organisation_core(p_venue_id uuid)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v public.venues;
  org_id uuid;
  candidates uuid[];
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  trusted_actor boolean;
begin
  trusted_actor := claims is null or coalesce(claims->>'role', '') = 'service_role'
    or public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]);
  select * into v from public.venues where id = p_venue_id for update;
  if not found then raise exception 'Location not found'; end if;
  if v.duplicate_of_id is not null then
    raise exception 'Location was merged; open its surviving location';
  end if;
  if v.organization_id is not null then return v.organization_id; end if;

  -- A unique match adopts an existing party; ambiguity gets its own auditable
  -- identity for review.
  if trusted_actor then candidates := api_private.venue_identity_candidates(v.id); end if;
  if cardinality(candidates) = 1 then
    org_id := candidates[1];
  else
    -- A deterministic location suffix avoids the legacy mint helper's 20-name
    -- retry ceiling for chains and common venue names during the large backfill.
    -- Description, tags and target groups stay on the location: a copy here
    -- would survive their correction.
    insert into public.organizations (name, slug, website, website_domain, city_id,
      country_id, logo_url, roles, field_provenance, status, email,
      phone, images, safety_gated, primary_venue_id, needs_attention)
    values (v.name, public.generate_slug(v.name) || '-location-' || v.id::text,
      v.website, public.org_normalize_domain(v.website), v.city_id, v.country_id,
      v.logo_url, array['venue'], jsonb_build_object('identity', jsonb_build_object(
        'source', 'unified_location', 'venue_id', v.id, 'at', now(),
        'ambiguous_candidates', coalesce(to_jsonb(candidates), '[]'::jsonb))),
      case when v.review_status = 'archived' then 'archived'
        when trusted_actor and v.review_status = 'approved' then 'active' else 'draft' end,
      v.email, v.phone, coalesce(v.images, '{}'), v.safety_gated, v.id,
      coalesce(cardinality(candidates) > 1, false)) returning id into org_id;
  end if;
  -- Linking a closed location archives a new profile (zz_organisation_follows_location).
  update public.venues set organization_id = org_id where id = v.id;
  update public.organizations set
    roles = case when roles @> array['venue'] then roles else array_append(roles, 'venue') end,
    primary_venue_id = coalesce(primary_venue_id, v.id)
  where id = org_id and (not roles @> array['venue'] or primary_venue_id is null);
  return org_id;
end;
$function$;

-- What the CMS opens for a location: {"organisation_id": …} or {"draft": …}.
create or replace function api_private.cms_venue_editor_record(p_venue_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v public.venues;
begin
  perform public.assert_admin_or_internal();
  select * into v from public.venues where id = p_venue_id;
  if not found then raise exception 'Location not found'; end if;
  if v.duplicate_of_id is not null then
    raise exception 'Location was merged; open its surviving location';
  end if;
  if v.organization_id is not null then
    return jsonb_build_object('organisation_id', v.organization_id);
  end if;
  if cardinality(api_private.venue_identity_candidates(v.id)) = 1 then
    -- Links the existing organisation; nothing is created or copied.
    return jsonb_build_object('organisation_id', public.cms_venue_organisation_core(v.id));
  end if;
  return jsonb_build_object('draft', jsonb_strip_nulls(jsonb_build_object(
    'name', v.name, 'roles', array['venue'], 'website', v.website, 'email', v.email,
    'phone', v.phone, 'logo_url', v.logo_url, 'images', coalesce(v.images, '{}'),
    'status', case
      when v.review_status = 'archived'
        or v.closure_status in ('permanently_closed', 'presumed_closed', 'demolished') then 'archived'
      when v.review_status = 'approved' then 'active' else 'draft' end))
    || jsonb_build_object('_locations', jsonb_build_array(to_jsonb(v))));
end;
$function$;

create or replace function public.cms_venue_editor_record(p_venue_id uuid)
returns jsonb language sql set search_path to '' as
$function$select api_private.cms_venue_editor_record(p_venue_id => $1)$function$;

revoke all on function api_private.venue_identity_candidates(uuid) from public, anon, authenticated;
revoke all on function api_private.organisation_closed_with_location(uuid) from public, anon, authenticated;
revoke all on function api_private.sync_organisation_closure(uuid) from public, anon, authenticated;
revoke all on function api_private.organisation_follows_location() from public, anon, authenticated;
revoke all on function public.cms_venue_organisation_core(uuid) from public, anon, authenticated;
revoke all on function api_private.cms_venue_editor_record(uuid) from public, anon;
revoke all on function public.cms_venue_editor_record(uuid) from public, anon;
grant execute on function api_private.cms_venue_editor_record(uuid) to authenticated, service_role;
grant execute on function public.cms_venue_editor_record(uuid) to authenticated, service_role;

-- Two larger functions are patched at exactly one place each.
do $patch$
declare
  src text;
  part record;
begin
  for part in select * from (values
    ('api_private.cms_organisation_save(uuid,jsonb,jsonb,timestamp with time zone)',
     $a$jsonb_build_object('identity', jsonb_build_object('source', 'cms', 'at', now()))$a$,
     $b$jsonb_build_object('identity', case
        when jsonb_array_length(coalesce(p_locations, '[]'::jsonb)) = 1
          and nullif(p_locations->0->>'id', '') is not null
        then jsonb_build_object('source', 'unified_location', 'venue_id', p_locations->0->>'id', 'at', now())
        else jsonb_build_object('source', 'cms', 'at', now()) end)$b$),
    ('api_private.cms_organisation_save(uuid,jsonb,jsonb,timestamp with time zone)',
     $a$if not found or v.organization_id is distinct from org_id or v.duplicate_of_id is not null then$a$,
     $b$-- A new organisation takes over the unlinked location it was opened from.
        if found and p_id is null and v.duplicate_of_id is null then
          if v.organization_id is not null then
            raise exception 'This location was linked to an organisation in the meantime. Reload before saving.' using errcode = 'PT409';
          end if;
          update public.venues set organization_id = org_id where id = location_id;
          v.organization_id := org_id;
        end if;
        if not found or v.organization_id is distinct from org_id or v.duplicate_of_id is not null then$b$),
    ('api_private.get_organization(text)',
     $a$'article_count', (select count(*)$a$,
     $b$'description', case when nullif(btrim(o.description), '') is null and o.roles <@ array['venue']::text[]
      then (select v.description from venues v where v.id = o.primary_venue_id
              and v.duplicate_of_id is null and v.review_status is distinct from 'archived'
              and ((select auth.uid()) is not null or v.safety_gated is not true))
      else o.description end,
    'article_count', (select count(*)$b$)
  ) p(fn, old_text, new_text) loop
    src := pg_get_functiondef(part.fn::regprocedure);
    if position(part.new_text in src) > 0 then continue; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
    if (length(src) - length(replace(src, part.old_text, ''))) / length(part.old_text) <> 1 then
      raise exception 'Expected exactly one match in %: %', part.fn, left(part.old_text, 60);
    end if;
    execute replace(src, part.old_text, part.new_text);
  end loop;
end
$patch$;

-- Glad Day Bookshop moved in 2025 (gladday.ca: open at 32 Lisgar St). The old
-- address was recorded as closed for good, and a venue merge had dropped the
-- link between the open shop and its organisation.
update public.venues v set organization_id = o.id
from public.organizations o
where v.slug = 'glad-day-bookshop-3' and v.organization_id is null and v.duplicate_of_id is null
  and o.id = (select x.organization_id from public.venues x
    where x.slug = 'glad-day-bookshop-2' and x.duplicate_of_id = v.id)
  and o.duplicate_of_id is null;
update public.venues set closure_status = 'relocated'
where slug = 'glad-day-bookshop' and closure_status = 'permanently_closed'
  and closure_source = 'https://www.gladday.ca/nextchapter';
update public.organizations o set primary_venue_id = v.id, address = v.address,
  postal_code = v.postal_code, latitude = v.latitude, longitude = v.longitude
from public.venues v, public.venues old
where v.slug = 'glad-day-bookshop-3' and v.organization_id = o.id
  and old.slug = 'glad-day-bookshop' and old.id = o.primary_venue_id and old.closure_status = 'relocated';

-- Existing profiles.
do $repair$
declare
  org uuid;
  archived int := 0;
  texts int;
begin
  for org in select o.id from public.organizations o
    where o.status = 'active' and o.roles <@ array['venue']::text[] and o.duplicate_of_id is null
      and exists (select 1 from public.venues v where v.organization_id = o.id and v.closed_at is not null)
  loop
    if api_private.organisation_closed_with_location(org) then
      perform api_private.sync_organisation_closure(org);
      archived := archived + 1;
    end if;
  end loop;
  -- Copies of a venue text that has been corrected since. Only where the
  -- revision history proves that the organisation still holds the old version.
  update public.organizations o set description = v.description
  from public.venues v
  where v.id = o.primary_venue_id and v.organization_id = o.id and v.duplicate_of_id is null
    and o.duplicate_of_id is null and o.roles <@ array['venue']::text[]
    and o.field_provenance #>> '{identity,source}' = 'unified_location'
    and nullif(btrim(v.description), '') is not null
    and nullif(btrim(o.description), '') is not null
    and o.description is distinct from v.description
    and exists (select 1 from public.content_revisions c
      where c.source_table = 'venues' and c.source_id = v.id
        and c.changed_fields @> array['description'] and c.before->>'description' = o.description);
  get diagnostics texts = row_count;
  raise notice 'archived % profiles of closed locations, updated % outdated text copies', archived, texts;
end
$repair$;

do $verify$
begin
  if exists (select 1 from public.organizations o
    where o.status = 'active' and not coalesce(o.field_provenance ? 'location_closure', false)
      and exists (select 1 from public.venues v where v.organization_id = o.id and v.closed_at is not null)
      and api_private.organisation_closed_with_location(o.id)) then
    raise exception 'An automatic profile of a closed location is still active';
  end if;
  if has_function_privilege('anon', 'public.cms_venue_editor_record(uuid)', 'execute') then
    raise exception 'cms_venue_editor_record must not be callable by anon';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
