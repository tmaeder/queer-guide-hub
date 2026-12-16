-- Series classification changes the native description-reuse finding independently of content edits.
set local lock_timeout='5s';
create function api_private.enqueue_event_series_quality_rescan()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 insert into api_private.event_quality_cluster_rescan(event_id)
 values(new.id) on conflict(event_id) do nothing;
 return new;
end $fn$;
revoke all on function api_private.enqueue_event_series_quality_rescan() from public,anon,authenticated;

create trigger events_series_quality_rescan
after update of series_key,is_recurring on public.events
for each row when(old.series_key is distinct from new.series_key or old.is_recurring is distinct from new.is_recurring)
execute function api_private.enqueue_event_series_quality_rescan();
