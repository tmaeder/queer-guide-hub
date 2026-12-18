-- Fill venues.street / house_number / address_extra from ingest.
--
-- 99991797623664 added the columns; this carries the parts in from sources
-- that deliver them separately (OSM addr:street / addr:housenumber first).
-- They travel as NormalizedItem.location.street / house_number /
-- address_extra through pipeline-normalize into ingestion_staging.
-- normalized_data->'location'.
--
-- WHY A TRIGGER ON THE STAGING ROW and not a change to
-- commit_venue_staging_item: that function has been patched in place by more
-- than ten migrations since its last full definition, so its live body is not
-- in any one file. A string patch against text this file cannot see would
-- either miss its anchor and abort `db push` for the whole repo, or land in
-- the wrong place. The commit already ends with one stable statement,
--   UPDATE ingestion_staging SET disposition = .., target_record_id = .. ,
-- so an AFTER UPDATE OF target_record_id trigger sees every committed venue
-- row without touching the commit function.
--
-- WHEN THE PARTS ARE WRITTEN (all must hold):
--   * the staged location has a street and an address line;
--   * the venue has no street yet (fill-if-empty; a human edit or an earlier
--     source is never overwritten);
--   * the venue's stored address is the SAME TEXT as the staged address
--     (compared with dedup_despace, i.e. case, accents and punctuation
--     ignored). On an update the commit keeps the venue's existing address,
--     which can be a different place than this source's; parts that do not
--     describe the stored address would make the page print a different
--     address than the one the venue has.
--
-- A failure here must not fail the commit: the venue is already written, and
-- the parts are an addition. The function catches everything and raises a
-- WARNING instead.

create or replace function public.staging_venue_address_parts()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  v_loc jsonb := coalesce(new.normalized_data->'location', '{}'::jsonb);
  v_street text := nullif(btrim(v_loc->>'street'), '');
  v_number text := nullif(btrim(v_loc->>'house_number'), '');
  v_extra text := nullif(btrim(v_loc->>'address_extra'), '');
  v_address text := nullif(btrim(v_loc->>'address'), '');
begin
  if v_street is null or v_address is null or public.dedup_despace(v_address) = '' then
    return null;
  end if;
  if char_length(v_street) > 200
     or char_length(coalesce(v_number, '')) > 32
     or char_length(coalesce(v_extra, '')) > 200 then
    return null;
  end if;

  update public.venues v
     set street = v_street,
         house_number = v_number,
         address_extra = v_extra
   where v.id = new.target_record_id
     and v.street is null
     and public.dedup_despace(v.address) = public.dedup_despace(v_address);

  return null;
exception when others then
  raise warning 'staging_venue_address_parts(%): %', new.id, sqlerrm;
  return null;
end
$fn$;

comment on function public.staging_venue_address_parts() is
  'AFTER UPDATE OF target_record_id on ingestion_staging: copies location.street / house_number / address_extra onto the committed venue when its stored address is the staged text and it has no street yet. Never fails the commit.';

drop trigger if exists trg_staging_venue_address_parts on public.ingestion_staging;
create trigger trg_staging_venue_address_parts
  after update of target_record_id on public.ingestion_staging
  for each row
  when (
    new.target_table = 'venues'
    and new.target_record_id is not null
    and new.target_record_id is distinct from old.target_record_id
  )
  execute function public.staging_venue_address_parts();

-- Postconditions.
do $verify$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.ingestion_staging'::regclass
      and tgname = 'trg_staging_venue_address_parts'
      and not tgisinternal
      and tgenabled <> 'D'
  ) then
    raise exception 'P1 failed: trg_staging_venue_address_parts is not attached and enabled';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'venues' and column_name = 'street'
  ) then
    raise exception 'P2 failed: venues.street is missing (99991797623664 must apply first)';
  end if;
end
$verify$;
