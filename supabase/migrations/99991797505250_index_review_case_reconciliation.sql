-- Restrict reconciliation to cases containing one of the changed source IDs.
begin;

set local lock_timeout = '5s';

create index if not exists admin_review_active_member_ids
  on public.admin_review_cases
  using gin (jsonb_path_query_array(members, '$[*].id'))
  where active;

create or replace function api_private.jev_reconcile(p_queue text, p_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  review_case public.admin_review_cases;
  member jsonb;
  remaining jsonb;
  source_view text;
  pending boolean;
begin
  for review_case in
    select c.*
    from public.admin_review_cases c
    where c.active
      and jsonb_path_query_array(c.members, '$[*].id') ?| p_ids::text[]
      and exists (
        select 1
        from jsonb_array_elements(c.members) m
        where m->>'queue_type' = p_queue and (m->>'id')::uuid = any(p_ids)
      )
    for update of c
  loop
    remaining := '[]';
    for member in select value from jsonb_array_elements(review_case.members) loop
      select s.view_name into source_view
      from public.admin_review_sources s
      where s.active and s.queue_key = member->>'queue_type';

      if source_view is null then
        pending := true;
      else
        execute format('select exists(select 1 from public.%I where id=$1)', source_view)
          into pending using (member->>'id')::uuid;
      end if;

      if pending then
        remaining := remaining || jsonb_build_array(member);
      end if;
    end loop;

    update public.admin_review_cases
    set members = remaining,
        item = coalesce(remaining->0, item),
        fingerprint = md5(remaining::text),
        active = jsonb_array_length(remaining) > 0
    where id = review_case.id;
  end loop;
end
$function$;

commit;
