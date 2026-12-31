-- Email backfill, part 3: the two exclusions parts 1-2 made while email was still
-- readable through the API. Since 99991798713605 the column is backend-only, so:
--   * a free-mail address (gmail@, hotmail@ ...) is stored too — it was skipped only
--     because publishing a private mailbox beside a sauna could out its owner;
--   * safety-gated venues/organisations get email too. Their PHONE and address stay
--     withheld (withhold_gated_website_enrichment): those are shown to members.
-- Same rule as part 2 otherwise: exactly one clean address in the venue's payloads,
-- fill-if-empty, provenance recorded.

set local app.actor = 'migration:email_backfill_gated_and_freemail';

-- Only once the column is backend-only. If this ever applies before the lockdown, it
-- does nothing rather than aborting db push for every queued migration.
do $run$
begin
  if pg_catalog.has_column_privilege('anon', 'public.venues', 'email', 'SELECT') then
    raise notice 'email backfill part 3 skipped: venues.email is still readable by anon';
    return;
  end if;

  create temp table _payload_email on commit drop as
  with raw as (
    select vs.venue_id, x.e
      from public.venue_sources vs
      join public.venues v on v.id = vs.venue_id
     cross join lateral (
       select m[1] e from regexp_matches(vs.payload::text,
         '"(?:email|contact:email|emails)"\s*:\s*\[?\s*"([^"]+)"', 'gi') m) x
     where v.email is null and v.duplicate_of_id is null
       and vs.payload::text like '%@%'
  ), cleaned as (
    select venue_id, public.canonicalize_contact_email(
             lower(regexp_replace(split_part(btrim(e), ';', 1), 'mailto$|^mailto:', '', 'i'))) e
      from raw
  )
  select venue_id, min(e) e
    from cleaned
   where e ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'
   group by 1 having count(distinct e) = 1;

  update public.venues v set email = p.e
    from _payload_email p where p.venue_id = v.id and v.email is null;

  insert into public.venue_field_provenance (venue_id, field, value, source, confidence, is_winning, observed_at)
  select venue_id, 'email', jsonb_build_object('value', e, 'from', 'venue_sources.payload'), 'source_payload', 0.9, true, now()
    from _payload_email
  on conflict (venue_id, field, source) do nothing;

  -- venue <-> identity-org email sync, gated pairs included now.
  update public.organizations o
     set email = v.email
    from public.venues v
   where v.id = o.primary_venue_id
     and o.email is null
     and nullif(btrim(v.email), '') is not null
     and v.duplicate_of_id is null
     and o.duplicate_of_id is null;

  update public.venues v
     set email = o.email
    from public.organizations o
   where o.primary_venue_id = v.id
     and v.email is null
     and nullif(btrim(o.email), '') is not null
     and v.duplicate_of_id is null
     and o.duplicate_of_id is null;

  if exists (select 1 from _payload_email p join public.venues v on v.id = p.venue_id where v.email is null) then
    raise exception 'email backfill part 3: payload emails were not written';
  end if;
end
$run$;
