-- Private guest rooms are never public (owner decision, 2026-12-25).
--
-- 312 venues and 312 hotels, all from one misterb&b import in April 2026, are rooms
-- in private homes: they name the host, the city and often a neighbourhood, and mark
-- the host as gay. That is a safety risk for private people, so they are kept for the
-- CMS only. This is reversible: the rows stay, only their publication state changes,
-- and the previous state is stamped on each row.
--
-- The rule is the database's, not an importer's: a listing whose link is a numeric
-- /rooms/ page on misterb&b or Airbnb is archived on every insert and update.
-- misterb&b also resells ordinary hotels under /rooms/i123-hotel; those are not matched.
--
-- What hides them:
--   hotels        archived_at (existing RLS hides it from everyone but staff)
--   venues        review_status 'archived' plus a restrictive policy, because the
--                 archived state alone is filtered by the app, not by RLS
--   organizations the identity rows minted from these venues: status 'archived'
--   list_spots() and nearby_map_points() run as owner and did not filter archived venues.

select set_config('app.actor', 'migration:99991798256874_private_guest_rooms_admin_only', true);
set local lock_timeout = '10s';

create or replace function public.is_private_host_listing(p_booking_url text, p_website text)
returns boolean
language sql
immutable
as $fn$
  select coalesce(p_booking_url ~* '^https?://([a-z0-9-]+[.])*(misterbandb[.]com|airbnb[.][a-z.]+)/rooms/[0-9]+([/?#]|$)', false)
      or coalesce(p_website ~* '^https?://([a-z0-9-]+[.])*(misterbandb[.]com|airbnb[.][a-z.]+)/rooms/[0-9]+([/?#]|$)', false)
$fn$;

comment on function public.is_private_host_listing(text, text) is
  'True for a room in a private home (numeric /rooms/ link on misterb&b or Airbnb). Such listings are CMS-only: guard_private_host_listing().';

create or replace function public.guard_private_host_listing()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
begin
  if tg_table_name = 'organizations' then
    if new.status = 'active' and new.primary_venue_id is not null
       and exists (select 1 from public.venues v
                    where v.id = new.primary_venue_id
                      and public.is_private_host_listing(v.booking_url, v.website)) then
      new.status := 'archived';
    end if;
    return new;
  end if;

  if not public.is_private_host_listing(new.booking_url, new.website) then
    return new;
  end if;

  if tg_table_name = 'venues' then
    if new.review_status is distinct from 'archived' then
      new.enrichment_status := jsonb_build_object(
        'private_host_listing', jsonb_build_object('at', now(), 'before',
          jsonb_build_object('review_status', new.review_status, 'seo_indexable', new.seo_indexable)))
        || coalesce(new.enrichment_status, '{}'::jsonb);  -- the first snapshot wins
      new.review_status := 'archived';
    end if;
  else
    if new.archived_at is null then
      new.enrichment_status := jsonb_build_object(
        'private_host_listing', jsonb_build_object('at', now(), 'before',
          jsonb_build_object('seo_indexable', new.seo_indexable)))
        || coalesce(new.enrichment_status, '{}'::jsonb);  -- the first snapshot wins
      new.archived_at := now();
      new.archived_reason := 'Private guest room: admin only';
    end if;
  end if;
  new.seo_indexable := false;
  return new;
end
$fn$;

revoke all on function public.guard_private_host_listing() from public, anon, authenticated;

-- BEFORE triggers fire in name order; zzzz_ runs after the ones that set the
-- review state or indexability.
drop trigger if exists zzzz_private_host_listing_guard on public.venues;
create trigger zzzz_private_host_listing_guard before insert or update on public.venues
  for each row execute function public.guard_private_host_listing();
drop trigger if exists zzzz_private_host_listing_guard on public.hotels;
create trigger zzzz_private_host_listing_guard before insert or update on public.hotels
  for each row execute function public.guard_private_host_listing();
drop trigger if exists zzzz_private_host_listing_guard on public.organizations;
create trigger zzzz_private_host_listing_guard before insert or update of status, primary_venue_id on public.organizations
  for each row execute function public.guard_private_host_listing();

-- Organizations first: the venue and hotel updates may touch their organization, and
-- a second update of one row in a transaction re-checks its foreign keys.
update public.organizations o
   set status = 'archived', updated_at = now()
  from public.venues v
 where v.id = o.primary_venue_id and o.status = 'active'
   and public.is_private_host_listing(v.booking_url, v.website);

update public.venues set updated_at = now()
 where public.is_private_host_listing(booking_url, website) and review_status is distinct from 'archived';
update public.hotels set updated_at = now()
 where public.is_private_host_listing(booking_url, website) and archived_at is null;

drop policy if exists venues_hide_private_host_listing on public.venues;
create policy venues_hide_private_host_listing on public.venues as restrictive for select to anon, authenticated
  using (
    review_status is distinct from 'archived'
    or not public.is_private_host_listing(booking_url, website)
    or public.has_any_role_jwt(array['admin'::app_role, 'moderator'::app_role, 'editor'::app_role])
  );
grant execute on function public.is_private_host_listing(text, text) to anon, authenticated, service_role;

-- Patched from the live definitions, exactly one anchor each.
do $patch$
declare
  p record;
  v_def text;
begin
  for p in
    select * from (values
      ('api_private.list_spots(text,text,text,uuid,integer,integer)',
       'and v.duplicate_of_id is null and v.closed_at is null and v.slug is not null'),
      ('public.nearby_map_points(double precision,double precision,double precision,integer)',
       'and (b.signed_in or v.category is distinct from ''cruising'')')
    ) t(fn, anchor)
  loop
    v_def := regexp_replace(pg_get_functiondef(p.fn::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
    continue when position('v.review_status is distinct from ''archived''' in v_def) > 0;
    if length(v_def) - length(replace(v_def, p.anchor, '')) <> length(p.anchor) then
      raise exception '%: expected the anchor exactly once', p.fn;
    end if;
    execute replace(v_def, p.anchor, p.anchor || chr(10) || '    and v.review_status is distinct from ''archived''');
  end loop;
end
$patch$;

do $verify$
declare
  v_bad int;
begin
  select (select count(*) from public.venues
           where public.is_private_host_listing(booking_url, website)
             and (review_status is distinct from 'archived' or seo_indexable))
       + (select count(*) from public.hotels
           where public.is_private_host_listing(booking_url, website)
             and (archived_at is null or seo_indexable))
       + (select count(*) from public.organizations o join public.venues v on v.id = o.primary_venue_id
           where o.status = 'active' and public.is_private_host_listing(v.booking_url, v.website))
    into v_bad;
  if v_bad <> 0 then
    raise exception 'P1 failed: % private guest room row(s) still published', v_bad;
  end if;

  if not public.is_private_host_listing('https://www.misterbandb.com/rooms/38992', null)
     or public.is_private_host_listing('https://www.misterbandb.com/rooms/i5606180-hotel', null)
     or public.is_private_host_listing(null, null) then
    raise exception 'P2 failed: is_private_host_listing misclassifies';
  end if;

  if (select count(*) from pg_trigger
       where tgname = 'zzzz_private_host_listing_guard' and tgenabled <> 'D') <> 3 then
    raise exception 'P3 failed: the guard is not attached to all three tables';
  end if;
end
$verify$;
