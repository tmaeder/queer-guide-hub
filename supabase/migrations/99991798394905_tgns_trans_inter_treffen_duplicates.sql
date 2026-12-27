-- Trans-Inter-Treffen Bern (third Wednesday, Villa Bernau, Seftigenstrasse
-- 243, Wabern) came in twice for two dates:
--   15 Sep 2027: the TGNS calendar holds the date twice; the copy with only
--     "Wabern" as its address is merged into the one with the street address.
--   20 Jan 2027: Display Magazin lists the same meeting (same title, time and
--     address) and dedup kept it apart from the TGNS import.
-- hab queer bern's "queer eat&meet" on the same evenings is NOT merged: it is
-- the wider community dinner at the Villa Bernau that includes this Stammtisch.

begin;

do $merge$
declare
  r record;
begin
  for r in select * from (values
      ('140f9854-7321-4aff-afe5-aed7f4458e25'::uuid, '18d0b99f-c549-4889-9b55-ecbaa8a1a793'::uuid),
      ('7fee26f4-64f7-4056-9b48-f34b2ff62e2b'::uuid, '1754ff53-2ea3-46f5-8bfe-07ad6c31488c'::uuid)
    ) v(keep_id, drop_id)
  loop
    if exists (select 1 from public.events where id = r.keep_id and duplicate_of_id is null)
       and exists (select 1 from public.events where id = r.drop_id and duplicate_of_id is null) then
      perform public._event_merge_core(r.keep_id, r.drop_id, null);
    end if;
  end loop;
end $merge$;

-- Postconditions count bad rows only: CI replays this file on a snapshot that
-- may predate these events, where there is nothing to check.
do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from public.events
   where id in ('18d0b99f-c549-4889-9b55-ecbaa8a1a793', '1754ff53-2ea3-46f5-8bfe-07ad6c31488c')
     and duplicate_of_id is null;
  if v_n <> 0 then raise exception '% duplicate Trans-Inter-Treffen events are still live', v_n; end if;

  select count(*) into v_n from public.event_sources
   where event_id in ('18d0b99f-c549-4889-9b55-ecbaa8a1a793', '1754ff53-2ea3-46f5-8bfe-07ad6c31488c');
  if v_n <> 0 then raise exception 'merged duplicates still own % source rows', v_n; end if;
end $verify$;

commit;
