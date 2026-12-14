-- Event description writes maintain an expression index under the writer's role.
-- This immutable invoker helper only normalizes/hashes its supplied text.
grant execute on function public.event_quality_description_fingerprint(text) to authenticated;
