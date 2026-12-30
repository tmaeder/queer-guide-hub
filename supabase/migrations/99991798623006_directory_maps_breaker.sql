-- A map renderer outage must not suspend unrelated publisher extractions.
insert into public.api_circuit_breakers(api_name,threshold,reset_timeout_seconds)
values ('directory_google_maps',3,300) on conflict(api_name) do nothing;
