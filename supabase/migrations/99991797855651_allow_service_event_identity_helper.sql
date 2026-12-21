-- The service-only event candidate RPC calls this helper as its caller.
grant execute on function api_private.event_identity_reason_base_20261211(jsonb, jsonb)
  to service_role;
