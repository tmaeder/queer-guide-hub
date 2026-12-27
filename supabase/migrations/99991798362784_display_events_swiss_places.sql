-- Upcoming DISPLAY events without a country, and so without a city (67 in the
-- next 60 days on 2026-12-27, 53 of them in Zürich or Geneva). The importer now
-- derives the country (source-display-magazin/place.ts); this applies the same
-- evidence to the rows it had already committed. A row without evidence, such as
-- one that says only "Walzenhausen", keeps its empty country and stays open.
--
-- Eleven of them turn out to be events another source had already published:
-- without a country they could not be recognised as the same. They are merged
-- into the published one (same title, start, city and venue), which is reversible.
set local lock_timeout = '5s';

insert into public.city_aliases (city_id, alias, locale)
select c.id, 'Bienne', 'fr' from public.cities c join public.countries co on co.id = c.country_id
where co.code = 'CH' and c.slug = 'biel-bienne' and c.duplicate_of_id is null
  and not exists (select 1 from public.city_aliases a where a.city_id = c.id and lower(a.alias) = 'bienne');

do $fix$
declare
  r record; v_ch uuid; v_city uuid; v_evidence text; v_keep uuid[]; v_linked int := 0; v_merged int := 0; v_open int := 0;
  -- first two postcode digits by town, as in place.ts
  c_postal constant jsonb := '{"zürich":"80","zurich":"80","genève":"12","genf":"12","geneva":"12","luzern":"60","lucerne":"60","basel":"40","bern":"30","berne":"30","winterthur":"84","lausanne":"10","biel":"25","bienne":"25","st. gallen":"90","baden":"54","chur":"70","zug":"63","aarau":"50","thun":"36","fribourg":"17"}';
begin
  select id into v_ch from public.countries where code = 'CH' and duplicate_of_id is null;
  if v_ch is null then return; end if;
  for r in
    select e.id, e.title, e.start_date, e.city, lower(btrim(e.city)) town, e.venue_name, e.address, e.postal_code, e.website, e.ticket_url, e.state
    from public.events e
    where e.duplicate_of_id is null and e.city_id is null and e.country_id is null and nullif(btrim(e.country), '') is null
      and e.start_date >= now() and nullif(btrim(e.city), '') is not null
      and exists (select 1 from public.event_sources s where s.event_id = e.id and s.source_slug = 'display-magazin')
    order by e.id
  loop
    v_city := null;
    begin
      select c.city_id into v_city from public.city_resolve_or_create(
        p_name => r.city, p_country_id => v_ch, p_region_hint => r.state, p_lat => null, p_lng => null, p_allow_create => false,
        p_source_slug => 'display-magazin', p_actor => 'migration', p_requester => 'event_backfill', p_requester_ref => r.id,
        p_postal_code => r.postal_code) c;
      v_evidence := case
        when r.postal_code is not null and r.postal_code !~ '^\d{4}$' then null
        when r.postal_code is not null and c_postal ? r.town then
          case when left(r.postal_code, 2) = c_postal->>r.town then 'postal_code' end
        when exists (select 1 from public.venues v where v.country_id = v_ch and v.duplicate_of_id is null
               and lower(btrim(v.name)) = lower(btrim(r.venue_name))
               and (lower(btrim(v.city)) = r.town
                 or (split_part(r.address, ',', 1) ~ '\d' and lower(btrim(split_part(v.address, ',', 1))) = lower(btrim(split_part(r.address, ',', 1))))))
          then 'known_venue'
        when v_city is not null and exists (select 1 from unnest(array[r.website, r.ticket_url]) u
               where u ~* '^https?://([^/:?#@]+\.)?[^/:?#@.]+\.(ch|swiss)([/:?#]|$)' and u !~* '^https?://([^/]+\.)?display-magazin\.ch') then 'swiss_website'
        when r.town = any(array['zürich','genève','genf','luzern','winterthur','lausanne','basel','bienne','st. gallen']) then 'unambiguous_city'
      end;
      if v_evidence is null then v_open := v_open + 1; continue; end if;
      select array_agg(k.id) into v_keep from public.events k
      where v_city is not null and k.city_id = v_city and k.start_date = r.start_date and k.id <> r.id
        and k.duplicate_of_id is null and k.status = 'active' and k.parent_event_id is null
        and public.dedup_despace(k.title) = public.dedup_despace(r.title)
        -- one film can start in two cinemas at the same minute
        and (nullif(btrim(k.venue_name), '') is null or public.dedup_despace(k.venue_name) = public.dedup_despace(r.venue_name));
      if cardinality(v_keep) = 1 then
        perform public._event_merge_core(v_keep[1], r.id, null);
        v_merged := v_merged + 1;
        continue;
      end if;
      update public.events set country = 'CH', country_id = v_ch, city_id = v_city,
        enrichment_status = coalesce(enrichment_status, '{}'::jsonb) || jsonb_build_object('event_city_link',
          jsonb_build_object('at', now(), 'linked', v_city is not null, 'matched_on', 'display_place', 'country_evidence', v_evidence)),
        updated_at = now()
      where id = r.id;
      v_linked := v_linked + 1;
    exception when others then
      v_open := v_open + 1;
      raise notice 'display event % not linked: %', r.id, sqlerrm;
    end;
  end loop;
  raise notice 'display events linked %, merged %, left open %', v_linked, v_merged, v_open;
end $fix$;
