-- Accept two official programme copies of the same publisher occurrence.
begin;

set local lock_timeout = '5s';

create function api_private.same_verified_festival_occurrence(p_keep uuid, p_drop uuid)
returns boolean
language sql stable set search_path = ''
as $match$
  select exists (
    select 1
    from public.events a
    join public.events b on b.id = p_drop
    join public.event_sources s on s.event_id = a.id and s.source_slug = 'festival-programme'
    join public.event_sources t on t.event_id = b.id and t.source_slug = s.source_slug
      and t.source_url = s.source_url
    where a.id = p_keep and a.id <> b.id
      and a.parent_event_id = b.parent_event_id
      and a.city_id = b.city_id and a.country_id = b.country_id
      and a.duplicate_of_id is null and b.duplicate_of_id is null
      and a.start_date = b.start_date and a.end_date = b.end_date and a.end_date > a.start_date
      and a.programme_official and b.programme_official and a.is_public and b.is_public
      and not a.safety_gated and not b.safety_gated
      and a.review_status = 'approved' and b.review_status = 'approved'
      and a.date_status = 'confirmed' and b.date_status = 'confirmed'
      and a.programme_role is not distinct from b.programme_role
      and public.dedup_despace(a.title) = public.dedup_despace(b.title)
      and length(public.dedup_despace(a.title)) >= 8
      and public.dedup_despace(split_part(a.venue_name, ',', 1)) =
        public.dedup_despace(split_part(b.venue_name, ',', 1))
      and length(public.dedup_despace(split_part(a.venue_name, ',', 1))) >= 4
      and (public.dedup_despace(a.venue_name) = public.dedup_despace(b.venue_name)
        or strpos(a.venue_name, ',') = 0 or strpos(b.venue_name, ',') = 0)
      and (a.venue_id is null or b.venue_id is null or a.venue_id = b.venue_id)
      and s.source_url ~ '^https://[a-zA-Z0-9.-]+/[^?#]+'
      and s.payload_hash ~ '^[a-f0-9]{64}$' and t.payload_hash ~ '^[a-f0-9]{64}$'
      and s.payload#>>'{normalized,metadata,edition_id}' = a.parent_event_id::text
      and t.payload#>>'{normalized,metadata,edition_id}' = b.parent_event_id::text
      and s.payload#>>'{normalized,start_date}' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      and t.payload#>>'{normalized,start_date}' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      and s.payload#>>'{normalized,end_date}' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      and t.payload#>>'{normalized,end_date}' ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      and case when pg_input_is_valid(s.payload#>>'{normalized,start_date}', 'timestamptz')
        and pg_input_is_valid(t.payload#>>'{normalized,start_date}', 'timestamptz')
        and pg_input_is_valid(s.payload#>>'{normalized,end_date}', 'timestamptz')
        and pg_input_is_valid(t.payload#>>'{normalized,end_date}', 'timestamptz')
        then (s.payload#>>'{normalized,start_date}')::timestamptz = a.start_date
          and (t.payload#>>'{normalized,start_date}')::timestamptz = b.start_date
          and (s.payload#>>'{normalized,end_date}')::timestamptz = a.end_date
          and (t.payload#>>'{normalized,end_date}')::timestamptz = b.end_date
        else false end
      and not exists (
        select 1 from (values
          (a.field_provenance), (b.field_provenance), (s.payload), (t.payload),
          (s.payload->'raw'), (t.payload->'raw'),
          (s.payload->'normalized'), (t.payload->'normalized'),
          (s.payload->'enriched'), (t.payload->'enriched'),
          (s.payload#>'{normalized,metadata}'), (t.payload#>'{normalized,metadata}'),
          (s.payload#>'{enriched,metadata}'), (t.payload#>'{enriched,metadata}')
        ) flags(value)
        where value ?| array['manual_hold','manual_review_required','requires_confirm',
          'force_review','human_reviewed','governance_resolution','hard_blocker']
          or value#>>'{editorial_review,decision}' = 'hold'
      )
  );
$match$;

revoke all on function api_private.same_verified_festival_occurrence(uuid, uuid) from public, anon, authenticated;

do $patch$
declare
  definition text := regexp_replace(pg_get_functiondef('public.run_dedup_review_autoapprove(numeric,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  anchor text := $anchor$AND (q.entity_type not in ('event','venue') or ($anchor$;
begin
  if length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Dedup review approval predicate changed';
  end if;
  execute replace(definition, anchor, $replacement$AND (q.entity_type not in ('event','venue')
        or (q.entity_type = 'event' and api_private.same_verified_festival_occurrence(q.keep_id, q.drop_id))
        or ($replacement$);
end
$patch$;

commit;
