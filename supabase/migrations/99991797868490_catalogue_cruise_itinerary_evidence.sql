-- Include the public cruise sailing and its ordered port calls in tag evidence.
create or replace view api_private.catalogue_event_tag_documents as
select 'event'::text as content_type,e.id as entity_id,e.title,e.slug,
  concat_ws(E'\n\n',e.description,e.admission_rules,e.dress_code,e.accessibility_notes,
    api_private.catalogue_tag_translations(e.title_i18n),api_private.catalogue_tag_translations(e.description_i18n),
    nullif(btrim(s.ship_name),''),nullif(btrim(s.cruise_line),''),nullif(btrim(s.region),''),
    nullif(btrim(s.sailing_type),''),nullif(btrim(s.crowd),''),
    return_city.name,array_to_string(s.price_includes,E'\n'),itinerary.body) as body,
  to_jsonb(coalesce(e.tags,'{}'::text[])||coalesce(e.target_groups::text[],'{}'::text[])
    ||coalesce(e.pride_subtypes::text[],'{}'::text[])||coalesce(e.accessibility_attributes,'{}'::text[])
    ||case when e.event_type<>'other' then array[e.event_type] else '{}'::text[] end)
    || coalesce(ports.labels,'[]'::jsonb) as labels
from public.events e
left join public.cruise_sailings s on s.event_id=e.id
left join public.cities return_city on return_city.id=s.return_city_id
left join lateral (
  select string_agg(concat_ws(E'\n',port_city.name,
    nullif(concat_ws(' ',
      case when p.day_number is not null then 'Day '||p.day_number end,
      to_char(p.port_date,'YYYY-MM-DD'),p.arrive_time,p.depart_time,
      case when p.is_sea_day then 'Sea day' end,case when p.is_overnight then 'Overnight' end,
      p.status),''),
    nullif(btrim(p.note),''),notes.body),E'\n\n' order by p.seq) as body
  from public.cruise_ports p
  left join public.cities port_city on port_city.id=p.city_id
  left join lateral (
    select string_agg(t.text,E'\n' order by t.locale) as body
    from public.cruise_note_translations t where t.source=p.note
  ) notes on p.note is not null
  where p.event_id=s.event_id
) itinerary on s.event_id is not null
left join lateral (
  select jsonb_agg(v.id order by v.id) as labels
  from api_private.catalogue_tag_vocabulary v
  where s.event_id is not null and v.canonical_entity_type='city'
    and v.publication_role='entity_redirect' and not v.is_adult and not v.is_sensitive
    and v.canonical_entity_id in (
      select p.city_id from public.cruise_ports p
      where p.event_id=s.event_id and not p.is_sea_day and p.status is distinct from 'cancelled'
      union select s.return_city_id
    )
) ports on s.event_id is not null
where e.is_public and not e.safety_gated and e.duplicate_of_id is null
  and e.review_status in ('approved','auto') and e.status in ('active','unconfirmed','completed');
