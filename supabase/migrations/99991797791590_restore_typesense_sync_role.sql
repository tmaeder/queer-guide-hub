-- Read the single private switch through its existing owner and fixed search path.
alter function api_private.typesense_include_gated() security definer;
grant execute on function api_private.typesense_include_gated() to service_role;

do $verify$
begin
  if not has_function_privilege('service_role', 'api_private.typesense_include_gated()', 'execute')
    or has_function_privilege('anon', 'api_private.typesense_include_gated()', 'execute')
    or has_function_privilege('authenticated', 'api_private.typesense_include_gated()', 'execute') then
    raise exception 'Unexpected Typesense eligibility helper privileges';
  end if;
end
$verify$;
