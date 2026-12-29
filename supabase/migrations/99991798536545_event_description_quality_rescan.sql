-- Formatting cleanup may deliberately leave events.updated_at unchanged.
-- The existing event-quality selector cannot detect this version change from
-- its input_updated_at alone. Queue only the exact changed canonical event;
-- do not alter timestamps, quality evidence, decisions or historical records.
create or replace function api_private.enqueue_event_description_quality_rescan()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 insert into api_private.event_quality_cluster_rescan(event_id,queued_at)
 values(new.id,clock_timestamp())
 on conflict(event_id) do update set queued_at=greatest(
   excluded.queued_at, api_private.event_quality_cluster_rescan.queued_at + interval '1 microsecond');
 return new;
end $fn$;
revoke all on function api_private.enqueue_event_description_quality_rescan() from public,anon,authenticated;

drop trigger if exists events_description_quality_rescan on public.events;
create trigger events_description_quality_rescan after update of description on public.events
 for each row when (old.description is distinct from new.description
   and new.duplicate_of_id is null
   and (new.updated_at is not distinct from old.updated_at or new.updated_at is null
       or new.updated_at<old.updated_at))
 execute function api_private.enqueue_event_description_quality_rescan();

-- Consume only the queue version visible to this scan. A description edit
-- racing the scan advances that token, even if it intentionally preserves
-- events.updated_at. The newer queue item is then left for the next scan.
do $patch$
declare d text;a text;b text;
begin
 d:=pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure);
 a:=$a$    select e.* from public.events e
    join unnest(v_ids) with ordinality u(id, n) on u.id = e.id
    order by u.n$a$;
 b:=$b$    select e.*,qr.queued_at as quality_rescan_queued_at from public.events e
    join unnest(v_ids) with ordinality u(id, n) on u.id = e.id
    left join api_private.event_quality_cluster_rescan qr on qr.event_id=e.id
    order by u.n$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Event quality rescan selector anchor changed';end if;
  d:=replace(d,a,b);
 end if;
 a:=$a$    delete from api_private.event_quality_cluster_rescan where event_id=r.id;$a$;
 b:=$b$    delete from api_private.event_quality_cluster_rescan
    where event_id=r.id and queued_at=r.quality_rescan_queued_at;$b$;
 if position(b in d)=0 then
  if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Event quality rescan consume anchor changed';end if;
  d:=replace(d,a,b);
 end if;
 execute d;
end $patch$;
