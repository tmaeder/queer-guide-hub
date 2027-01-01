-- Overpass requests for edge functions, sent from the database.
--
-- Measured 2027-01-01: the Supabase edge runtime appends
-- "(variant; SupabaseEdgeRuntime/…; ref=…)" to every outgoing User-Agent, and
-- overpass-api.de answers that User-Agent with HTTP 406 — GET or POST, with or
-- without Accept. The same request from Postgres (extensions.http) gets 200.
-- That is why venue-accessibility-osm probed "error" on every run since
-- mid-December and never looked at a venue.
--
-- service_role only. The endpoint must be one of the listed Overpass mirrors,
-- so this cannot be used to reach arbitrary hosts. The 7 s curl timeout stays
-- under service_role's 8 s statement_timeout; a slower answer comes back as
-- status 0 and the caller treats it as "ask again later".

create or replace function public.overpass_query(p_endpoint text, p_query text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r extensions.http_response;
begin
  if p_endpoint not in (
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter'
  ) then
    raise exception 'overpass_query: endpoint not allowed: %', p_endpoint using errcode = '22023';
  end if;
  if length(p_query) > 20000 then
    raise exception 'overpass_query: query too long' using errcode = '22023';
  end if;

  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '7');
  begin
    r := extensions.http((
      'POST', p_endpoint,
      array[extensions.http_header('User-Agent', 'QueerGuideBot/1.0 (https://queer.guide; contact@queer.guide)')],
      'application/x-www-form-urlencoded',
      'data=' || extensions.urlencode(p_query)
    )::extensions.http_request);
  exception when others then
    return jsonb_build_object('status', 0, 'error', sqlerrm);
  end;

  begin
    return jsonb_build_object('status', r.status, 'body', r.content::jsonb);
  exception when others then
    -- Overpass answers overload with an HTML page; the caller reads a null
    -- body on a 200 as "busy".
    return jsonb_build_object('status', r.status, 'body', null);
  end;
end;
$$;

revoke all on function public.overpass_query(text, text) from public, anon, authenticated;
grant execute on function public.overpass_query(text, text) to service_role;
