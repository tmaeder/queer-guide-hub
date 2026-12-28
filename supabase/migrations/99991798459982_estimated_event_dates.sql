-- Estimated event dates stay estimates until a source with its own date confirms them.
--
-- The Misterb&b pride calendar prints a day for next year's prides before the organiser has
-- announced one, and prints different days for the same pride (Cologne 18 June and 4 July,
-- Sao Paulo 30 May, 1 June and 6 June). Measured 2026-12-28: 49 upcoming events had this list as
-- their only source and still read "confirmed".
--
-- 1. The list counts as an estimate, like gayout. So does any source row whose metadata says
--    date_status 'projected' (set by source-agenda-feeds).
-- 2. A source with its own date confirms an estimate and brings its date along. Before, any other
--    source confirmed the estimated day even when it named a different one.
-- 3. A pride with an estimated date is recognised by city, year and name, so the announced date
--    lands on the same event instead of creating a second one. Two candidates mean no match.
set local lock_timeout = '10s';
set local statement_timeout = '110s';

create or replace function public.event_source_slug_is_projection(slug text)
returns boolean language sql immutable set search_path = '' as $$
 select coalesce(slug in ('gayout', 'agenda-misterbandb-gay-pride') or slug like 'seed:clone-from-%', false)
$$;

create or replace function public.event_source_is_projection(s public.event_sources)
returns boolean language sql immutable set search_path = '' as $$
 select public.event_source_slug_is_projection(s.source_slug)
  or coalesce(s.payload #>> '{normalized,metadata,date_status}' = 'projected', false)
$$;

create or replace function public.tg_event_source_confirms_date()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
 a text := coalesce(new.payload #>> '{normalized,start_date}', new.payload #>> '{normalized,dates,start}');
 b text := coalesce(new.payload #>> '{normalized,end_date}', new.payload #>> '{normalized,dates,end}');
 v_start timestamptz;
 v_end timestamptz;
begin
 if public.event_source_is_projection(new) then return new; end if;
 -- No date in the source, no confirmation of ours.
 if a is null or not pg_input_is_valid(a, 'timestamptz') then return new; end if;
 v_start := a::timestamptz;
 if b is not null and pg_input_is_valid(b, 'timestamptz') and b::timestamptz >= v_start then v_end := b::timestamptz; end if;
 update public.events e set date_status = 'confirmed',
   start_date = case when (e.start_date at time zone 'UTC')::date = (v_start at time zone 'UTC')::date then e.start_date else v_start end,
   end_date = case when (e.start_date at time zone 'UTC')::date = (v_start at time zone 'UTC')::date then coalesce(v_end, e.end_date) else v_end end,
   field_provenance = coalesce(e.field_provenance, '{}') || jsonb_build_object('date_status', jsonb_build_object(
    'source', new.source_slug, 'source_url', new.source_url, 'at', now(),
    'previous_start', e.start_date, 'previous_end', e.end_date))
  where e.id = new.event_id and e.date_status = 'projected'
   and extract(year from e.start_date at time zone 'UTC') = extract(year from v_start at time zone 'UTC');
 return new;
end $$;

create or replace function api_private.match_estimated_pride(d jsonb)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
 v_start timestamptz := (d ->> 'start_date')::timestamptz;
 v_city uuid := nullif(d ->> 'city_id', '')::uuid;
 v_tokens text[];
 v_ids uuid[];
begin
 -- Only for a record on its way in. The same resolver guards edits of stored events, and an
 -- edit must not fail because two estimates for one pride already exist.
 if nullif(d ->> 'id', '') is not null then return null; end if;
 if v_start is null or v_city is null or v_start < now() or nullif(d ->> 'parent_event_id', '') is not null then return null; end if;
 v_tokens := api_private.event_name_tokens(d ->> 'title', d ->> 'city', true);
 if coalesce(cardinality(v_tokens), 0) = 0 then return null; end if;
 select array_agg(e.id) into v_ids from public.events e
  where e.city_id = v_city and e.duplicate_of_id is null and e.parent_event_id is null
   and e.event_type = 'pride' and coalesce(e.status, 'active') = 'active' and e.start_date > now()
   and extract(year from e.start_date at time zone 'UTC') = extract(year from v_start at time zone 'UTC')
   and (e.date_status = 'projected' or public.event_source_slug_is_projection(d ->> 'data_source'))
   and api_private.event_name_tokens(e.title, e.city, true) = v_tokens;
 return case when cardinality(v_ids) = 1 then v_ids[1] end;
end $$;
revoke all on function api_private.match_estimated_pride(jsonb) from public, anon, authenticated;

-- functiondef-assert-ok: replaces one exact line of code that carries a comment, never matches prose
do $patch$
declare
 src text := pg_get_functiondef('api_private.resolve_content_identity(text,jsonb)'::regprocedure);
 old_line text := ' return null; -- Ambiguity is not an identity.';
begin
 if position('match_estimated_pride' in src) > 0 then return; end if;
 if (length(src) - length(replace(src, old_line, ''))) / length(old_line) <> 1 then
  raise exception 'resolve_content_identity changed; adapt this migration';
 end if;
 execute replace(src, old_line, ' if kind=''event'' then return api_private.match_estimated_pride(d); end if;' || chr(10) || old_line);
end $patch$;

update public.event_agenda_feeds set config = config || '{"dates_projected": true}'::jsonb
 where slug = 'misterbandb-gay-pride';

-- Events that only the estimate lists name, unless a person has set the date.
select set_config('app.actor', 'migration:estimated_event_dates', true);
update public.events e set date_status = 'projected'
 where e.date_status = 'confirmed' and e.start_date > now() and e.duplicate_of_id is null
  and exists (select 1 from public.event_sources s where s.event_id = e.id and s.source_slug = 'agenda-misterbandb-gay-pride')
  and not exists (select 1 from public.event_sources s where s.event_id = e.id and not public.event_source_is_projection(s))
  and not exists (select 1 from public.content_revisions r where r.source_table = 'events' and r.source_id = e.id
   and r.actor_kind in ('human', 'declared') and r.changed_fields && array['start_date', 'end_date', 'date_status']);
