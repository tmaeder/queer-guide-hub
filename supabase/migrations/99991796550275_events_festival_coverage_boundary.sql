-- Keep privileged access to crawler summaries outside the exposed API schema.
alter function public.festival_programme_coverage(uuid) set schema api_private;
create function public.festival_programme_coverage(p_event_id uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select api_private.festival_programme_coverage(p_event_id);
$$;
revoke all on function public.festival_programme_coverage(uuid) from public;
grant execute on function public.festival_programme_coverage(uuid) to anon, authenticated, service_role;
