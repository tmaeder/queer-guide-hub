-- An event can no longer point at a merged-away venue.
--
-- Measured on prod 2026-12-19: 5 live events had venue_id on a venue whose
-- duplicate_of_id is set. Two (Berghain) sit on a legacy unaudited merge. The
-- other three are the reason this is a trigger and not a one-off: the
-- "Anthem Orlando" duplicate was merged on 2026-11-22 and three outxout events
-- were created on 2026-11-25, all attached to the merged-away row. The merge
-- core moves the events a venue has when it merges; nothing stopped a writer
-- from attaching a NEW event to the dead row afterwards, and events carry
-- venue_id from several writers (staging commit, link_event_venues, admin
-- edits). One BEFORE trigger on events covers all of them.
--
-- It follows duplicate_of_id to the survivor (5 hops; a cycle leaves the value
-- as written). It is named a00_event_merged_venue so it fires before
-- a00_event_nonvenue_link, zzz_event_venue_geography and the location and
-- safety triggers, which all then read the survivor.
--
-- unmerge_venues moves events BACK onto the dropped venue before it clears
-- that venue's duplicate_of_id, so the trigger stands aside while
-- app.venue_unmerge is set, and unmerge_venues now sets it. Without that, an
-- un-merge would report success and leave every event on the keep row.

create or replace function api_private.event_venue_follow_merge()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
declare v_next uuid; v_hops int := 0; v_id uuid := new.venue_id;
begin
  if v_id is null or coalesce(current_setting('app.venue_unmerge', true), '') = 'on' then
    return new;
  end if;
  loop
    select duplicate_of_id into v_next from public.venues where id = v_id;
    exit when v_next is null or v_hops >= 5;
    v_id := v_next;
    v_hops := v_hops + 1;
  end loop;
  if v_next is null then
    new.venue_id := v_id;
  end if;
  return new;
end
$function$;

drop trigger if exists a00_event_merged_venue on public.events;
create trigger a00_event_merged_venue
  before insert or update of venue_id on public.events
  for each row execute function api_private.event_venue_follow_merge();

do $patch$
declare
  v_src text := pg_get_functiondef('api_private.unmerge_venues(uuid,boolean)'::regprocedure);
  v_anchor text := E'    v_moved := a.details->''moved'';\n';
  v_flag text := E'    perform set_config(''app.venue_unmerge'', ''on'', true);\n';
  v_n int;
begin
  if position(v_flag in v_src) > 0 then
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor);
  if v_n <> 1 then
    raise exception 'unmerge_venues: expected the moved-rows line exactly once, found %', v_n;
  end if;
  execute replace(v_src, v_anchor, v_anchor || v_flag);
end
$patch$;

-- Move the events already on a merged venue. Naming venue_id in the SET is
-- what fires the trigger; it does the redirect.
select set_config('app.actor', 'migration:99991797671582_events_follow_merged_venue', true);
update public.events e set venue_id = e.venue_id
from public.venues v
where v.id = e.venue_id and v.duplicate_of_id is not null and e.duplicate_of_id is null;

do $verify$
declare n int;
begin
  select count(*) into n from public.events e join public.venues v on v.id = e.venue_id
  where e.duplicate_of_id is null and v.duplicate_of_id is not null;
  if n <> 0 then
    raise exception 'P1 failed: % live events still on merged venues', n;
  end if;
  if position($a$set_config('app.venue_unmerge', 'on', true)$a$ in
     regexp_replace(pg_get_functiondef('api_private.unmerge_venues(uuid,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P2 failed: unmerge_venues does not set app.venue_unmerge';
  end if;
end
$verify$;
