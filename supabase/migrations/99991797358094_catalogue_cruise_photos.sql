begin;
set local lock_timeout='5s';
-- This sailing is catalogued under parties; retain its classification.
update public.events e
set images=array['https://admin.the-cruise.eu/app/uploads/2025/02/CEL_EQ_Aerial_30web-1.jpg'],
    field_provenance=coalesce(e.field_provenance,'{}'::jsonb)||jsonb_build_object('cruise_photo','{"kind":"trip","source_url":"https://www.the-cruise.eu/destinations/2027-western-med/ship","credit":"The Cruise by La Démence","checked_at":"2026-12-15"}'::jsonb)
where e.id='5e8167c2-20db-442e-8249-ecab1fc7d531' and e.duplicate_of_id is null
  and exists(select 1 from public.cruise_sailings c where c.event_id=e.id)
  and coalesce(array_length(e.images,1),0)=0;
commit;
