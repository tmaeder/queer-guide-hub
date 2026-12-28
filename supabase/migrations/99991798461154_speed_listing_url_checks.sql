begin;

-- Cache the lookup plan across trigger calls. Most URLs need only a host
-- check. Parse paths only for matching hosts with path-specific rules.
create or replace function public.listing_source_kind(p_url text)
returns text language plpgsql stable strict set search_path = '' as $$
declare
  parsed_host text := public.url_host(p_url);
begin
  if parsed_host is null then return null; end if;

  return (
    select l.kind
    from public.listing_source_hosts l
    where (parsed_host = l.host or parsed_host like '%.' || l.host)
      and (l.path_prefix = '' or public.url_path(p_url) like l.path_prefix || '%')
    order by case l.kind when 'listing' then 0 when 'booking' then 1 else 2 end
    limit 1
  );
end;
$$;

CREATE OR REPLACE FUNCTION public.sanitize_website_field()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  col text := case when tg_table_name = 'personalities' then 'website_url' else 'website' end;
  v text;
  k text;
  t text;
  ticket_kind text;
  r jsonb;
  removed jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'personalities' then v := new.website_url; else v := new.website; end if;
  k := public.listing_source_kind(v);
  if k = 'ticketing' and tg_table_name in ('events', 'festivals') then
    k := null;
  end if;
  if tg_table_name in ('events', 'festivals') then
    t := new.ticket_url;
    -- Ticketing URLs are allowed in both fields. Reuse the website decision
    -- only within this row so later writes always see current host rules.
    ticket_kind := case when t = v then k else public.listing_source_kind(t) end;
    if coalesce(ticket_kind, '') not in ('listing', 'booking') then t := null; end if;
  elsif tg_table_name = 'personalities' then
    -- profile_url is the person's own profile, never the directory they were
    -- imported from (that belongs in personality_sources).
    t := new.profile_url;
    if public.listing_source_kind(t) is null then t := null; end if;
  end if;
  if k is null and t is null then
    return new;
  end if;

  r := to_jsonb(new);
  if k is not null then
    if k = 'booking' and tg_table_name in ('venues', 'hotels') and nullif(r->>'booking_url', '') is null then
      r := r || jsonb_build_object('booking_url', v);
    else
      removed := removed || jsonb_build_object(col, v);
    end if;
    r := r || jsonb_build_object(col, null);
    if r ? 'website_domain' then
      r := r || '{"website_domain": null}'::jsonb;
    end if;
  end if;
  if t is not null then
    if tg_table_name = 'personalities' then
      removed := removed || jsonb_build_object('profile_url', t);
      r := r || '{"profile_url": null}'::jsonb;
    else
      removed := removed || jsonb_build_object('ticket_url', t);
      r := r || '{"ticket_url": null}'::jsonb;
    end if;
  end if;
  if removed <> '{}'::jsonb and r ? 'enrichment_status' then
    r := r || jsonb_build_object('enrichment_status',
      coalesce(nullif(r->'enrichment_status', 'null'::jsonb), '{}'::jsonb)
        || jsonb_build_object('listing_url_removed', removed || jsonb_build_object('at', now())));
  end if;
  new := jsonb_populate_record(new, r);
  return new;
end;
$function$
;

commit;
