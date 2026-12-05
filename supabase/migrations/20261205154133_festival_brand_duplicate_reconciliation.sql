-- Event deduplication must also retire brands backed only by those duplicates.
-- Keep alias rows and brand keys so future editions reuse the canonical brand.
create or replace function api_private.reconcile_duplicate_festival_brands()
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  pair record;
  merged integer := 0;
begin
  for pair in
    select d.id, (array_agg(distinct k.id))[1] as keeper_id
      from public.festivals d
      join public.events e on e.festival_id = d.id
      left join public.events canonical on canonical.id = e.duplicate_of_id
      left join public.festivals k on k.id = canonical.festival_id
     where d.listed and d.merged_into_id is null
       -- The existing linker follows one redirect hop; never create chains.
       and not exists (select 1 from public.festivals alias where alias.merged_into_id = d.id)
     group by d.id
    having count(distinct k.id) = 1
       and bool_and(
         e.duplicate_of_id is not null
         and canonical.duplicate_of_id is null
         and coalesce(k.listed, false)
         and k.merged_into_id is null
         and k.id <> d.id
         and coalesce(k.city_id = d.city_id, false)
         and k.country_id is not distinct from d.country_id)
  loop
    update public.festivals
       set listed = false,
           merged_into_id = pair.keeper_id,
           unlisted_reason = 'Duplicate brand: all editions merged into canonical festival',
           updated_at = now()
     where id = pair.id and merged_into_id is null;
    -- Existing festival_merge_slug_redirect creates the old URL redirect.
    update public.events set festival_id = pair.keeper_id where festival_id = pair.id;
    merged := merged + 1;
  end loop;
  return merged;
end;
$$;

revoke all on function api_private.reconcile_duplicate_festival_brands() from public, anon, authenticated;
grant execute on function api_private.reconcile_duplicate_festival_brands() to service_role;

-- Run after new editions have been linked, before refreshing brand dates.
do $patch$
declare
  definition text := pg_get_functiondef('public.run_festival_brand_link(integer)'::regprocedure);
  anchor text := '  -- A brand''s dates mirror its latest edition';
  addition text := '  perform api_private.reconcile_duplicate_festival_brands();';
begin
  if position(addition in definition) > 0 then return; end if;
  if (length(definition) - length(replace(definition, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'Festival linker date-refresh anchor missing or ambiguous';
  end if;
  execute replace(definition, anchor, addition || chr(10) || chr(10) || anchor);
end;
$patch$;

-- Repair the reported brands using their already-confirmed event merges.
select api_private.reconcile_duplicate_festival_brands();
