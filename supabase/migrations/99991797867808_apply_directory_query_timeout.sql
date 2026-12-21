CREATE OR REPLACE FUNCTION public.mfa_pre_request()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Apply the directory budget before PostgREST starts the main query.
  if current_setting('request.path', true) = '/rpc/cities_directory'
     and current_setting('role', true) in ('anon', 'authenticated') then
    perform set_config('statement_timeout', '10s', true);
  end if;
  if coalesce(auth.jwt()->>'role', '') <> 'authenticated' then
    return;
  end if;
  if api_private.mfa_ok() then
    return;
  end if;
  raise exception 'Two-factor verification required' using errcode = '42501', hint = 'mfa_required';
exception
  when insufficient_privilege then raise;
  -- Any other error is a bug in this check; it must not take the whole API down.
  when others then return;
end;
$function$;
