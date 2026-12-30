-- A new URL needs a new sweep. Do not move active ten-minute leases.
create or replace function api_private.directory_refresh_changed_links() returns integer
language plpgsql security invoker set search_path='' as $$
declare saved integer;
begin
 with batch as materialized (
   select d.kind,d.entity_id from public.directory_social_checks d
   join api_private.directory_social_scope s using(kind,entity_id)
   where d.evidence ? 'checked_url' and d.evidence->>'checked_url' is distinct from s.website
     and d.due_at>now()+interval '10 minutes' and d.checked_at is not null
   order by d.checked_at limit 60 for update of d skip locked
 )
 update public.directory_social_checks d set due_at=now()-interval '1 day'
 from batch b where d.entity_id=b.entity_id and d.kind=b.kind;
 get diagnostics saved=row_count;
 return saved;
end $$;

revoke all on function api_private.directory_refresh_changed_links() from public,anon,authenticated;

select cron.schedule('directory-refresh-changed-links','*/15 * * * *','select api_private.directory_refresh_changed_links()');

select api_private.directory_refresh_changed_links();
