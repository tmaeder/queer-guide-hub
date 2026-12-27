-- Villa Vida lists its 6 Feb 2027 nonbinary meetup on two event pages
-- ("Nonbinary Meet-Up Vienna" and "Nonbinary & Genderfluid Meet-Up"): same
-- venue, same start and end, same description of one monthly gathering. The
-- agenda feed imported both and dedup kept them apart on the differing title.
-- Merge the second into the first; its source moves along, so the next feed
-- run maps that page onto the kept event instead of recreating it.

begin;

do $merge$
begin
  if exists (select 1 from public.events where id = 'bdeafe45-20ef-48cb-aa4c-dd61b2ddb708' and duplicate_of_id is null)
     and exists (select 1 from public.events where id = '9c420b66-83de-4a17-9adf-0a64d0f46f28' and duplicate_of_id is null) then
    perform public._event_merge_core('bdeafe45-20ef-48cb-aa4c-dd61b2ddb708', '9c420b66-83de-4a17-9adf-0a64d0f46f28', null);
  end if;
end $merge$;

-- Postconditions count bad rows only: CI replays this file on a snapshot that
-- may predate both events, where there is nothing to check.
do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from public.events
   where id = '9c420b66-83de-4a17-9adf-0a64d0f46f28' and duplicate_of_id is null;
  if v_n <> 0 then raise exception 'the duplicate nonbinary meetup is still live'; end if;

  select count(*) into v_n from public.event_sources
   where event_id = '9c420b66-83de-4a17-9adf-0a64d0f46f28';
  if v_n <> 0 then raise exception 'the duplicate still owns % source rows', v_n; end if;
end $verify$;

commit;
