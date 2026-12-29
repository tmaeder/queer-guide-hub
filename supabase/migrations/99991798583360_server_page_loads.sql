-- No per-request records. Only Pages can increment the current minute.
create table if not exists umami.server_page_loads (
  bucket timestamptz not null,
  device text not null check (device in ('desktop', 'mobile', 'tablet')),
  loads bigint not null default 1,
  primary key (bucket, device)
);
alter table umami.server_page_loads enable row level security;
revoke all on umami.server_page_loads from public, anon, authenticated;

create or replace function public.record_server_page_load(p_device text)
returns void language sql security definer set search_path = '' as $$
  insert into umami.server_page_loads (bucket, device)
  values (date_trunc('minute', now()), p_device)
  on conflict (bucket, device) do update set loads = umami.server_page_loads.loads + 1;
$$;
revoke all on function public.record_server_page_load(text) from public, anon, authenticated;
grant execute on function public.record_server_page_load(text) to service_role;

-- Keep the existing service-only dashboard and its filters intact.
do $$
declare
  definition text := pg_get_functiondef('public.umami_dashboard_stats(integer,text,text)'::regprocedure);
  extra text := $extra$
  RETURN result || jsonb_build_object(
    'serverStartedAt', (select min(bucket) from umami.server_page_loads),
    'serverPageLoads', (select coalesce(sum(loads), 0) from umami.server_page_loads
      where bucket >= date_trunc('minute', v_start) and bucket <= now()
      and (p_device is null or device = p_device))
  );$extra$;
begin
  if strpos(definition, 'serverPageLoads') > 0 then return; end if;
  if strpos(definition, 'RETURN result;') = 0 then raise exception 'Unexpected analytics definition'; end if;
  execute replace(definition, 'RETURN result;', extra);
end;
$$;
notify pgrst, 'reload schema';
