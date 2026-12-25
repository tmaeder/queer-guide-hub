-- Zürich: five venue rows are rooms of the Zollhaus, not places of their own.
--
-- An event import wrote "<venue>, <room>" into the venue name, which created
-- address-less rows for das GLEIS and the Regenbogenhaus. Merging moves their
-- events to the real venue; each event keeps the room in its venue_name.
-- Undo with unmerge_venues(audit_id).
--
-- The seven party names at Spitalgasse 5 ("FRIYEAH!", "NIGHT PRIDE", ...) need
-- nothing: they were already archived as non-venues and have no events.

select set_config('app.actor', 'migration:99991798237938_zuerich_room_venues_merge', true);

do $rooms$
declare
  p record;
begin
  for p in
    select * from (values
      ('739d6353-bbaf-41b8-9d5a-c777deb157ce'::uuid, 'b1e655c0-3376-42bd-b81a-2b14652f0d4d'::uuid), -- GLEIS // House of Books & Fluid
      ('739d6353-bbaf-41b8-9d5a-c777deb157ce'::uuid, '0dd35bd0-6bff-436e-9a86-24bd0e6d97f1'::uuid), -- Gleis // House of Color
      ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, '56ac402c-4362-4a2b-afd2-8cda939ba907'::uuid), -- Regenbogenhaus, House of Books und Fluid
      ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, '7f7ba074-cf20-454b-94b2-d2d2731c75b8'::uuid), -- Regenbogenhaus, House of Love
      ('22b61a52-29a4-4faa-9bcf-da70b3f222c3'::uuid, 'd0623b45-78d2-4b8b-abb2-2773b73001e4'::uuid)  -- Regenbogenhaus, Zollküche
    ) t(keep_id, drop_id)
  loop
    if exists (select 1 from public.venues k, public.venues d
                where k.id = p.keep_id and d.id = p.drop_id
                  and k.duplicate_of_id is null and d.duplicate_of_id is null
                  and k.closed_at is null) then
      perform public._venue_merge_core(p.keep_id, p.drop_id, null);
    else
      raise notice 'skip merge %<-%: a row moved or is already merged', p.keep_id, p.drop_id;
    end if;
  end loop;
end
$rooms$;

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from public.events e
    join public.venues v on v.id = e.venue_id
   where v.id in ('b1e655c0-3376-42bd-b81a-2b14652f0d4d', '0dd35bd0-6bff-436e-9a86-24bd0e6d97f1',
                  '56ac402c-4362-4a2b-afd2-8cda939ba907', '7f7ba074-cf20-454b-94b2-d2d2731c75b8',
                  'd0623b45-78d2-4b8b-abb2-2773b73001e4')
     and v.duplicate_of_id is not null;
  if v_bad <> 0 then
    raise exception 'zuerich rooms: % event(s) left on a merged room', v_bad;
  end if;
end
$verify$;
