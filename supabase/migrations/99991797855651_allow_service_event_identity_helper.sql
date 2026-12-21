-- The service-only event candidate RPC calls this helper as its caller.
grant execute on function api_private.event_identity_reason_base_20261211(jsonb, jsonb)
  to service_role;

-- Multi-week event editions can exceed the REST role's default budget.
alter function public.find_event_identity_candidates(
  text, timestamptz, uuid, text, numeric, numeric, text, integer,
  timestamptz, uuid, text, uuid, text
) set statement_timeout = '25s';

notify pgrst, 'reload schema';
