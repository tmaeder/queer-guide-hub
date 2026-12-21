-- Keep recovered publisher text private. The public description is separately
-- sourced and may be much shorter than the copy the catalogue matcher checks.
create table api_private.catalogue_recovered_publisher_bodies (
  content_type text not null check (content_type in ('event', 'venue')),
  entity_id uuid not null,
  subject jsonb not null,
  description_hash text not null,
  source_url text not null check (source_url ~ '^https?://'),
  source_body text not null check (char_length(source_body) between 40 and 25000),
  source_hash text not null check (source_hash ~ '^[[:xdigit:]]{64}$'),
  retrieved_at timestamptz not null,
  primary key (content_type, entity_id)
);

alter table api_private.catalogue_recovered_publisher_bodies enable row level security;
revoke all on api_private.catalogue_recovered_publisher_bodies from public, anon, authenticated;

create function api_private.catalogue_recovered_publisher_text(
  p_type text, p_id uuid, p_subject jsonb, p_description text
)
returns text
language sql stable
set search_path to ''
as $body$
  select copy.source_body
  from api_private.catalogue_recovered_publisher_bodies copy
  where copy.content_type = p_type and copy.entity_id = p_id
    and copy.subject = p_subject
    and copy.description_hash = md5(p_description)
$body$;

revoke all on function api_private.catalogue_recovered_publisher_text(text, uuid, jsonb, text)
  from public, anon, authenticated;

-- Keep the currently deployed predicates, structured labels, and cruise copy.
-- An edition, location, or editorial change invalidates the old publisher copy.
do $views$
declare
  venue_view text := pg_get_viewdef('api_private.catalogue_search_tag_documents'::regclass, true);
  event_view text := pg_get_viewdef('api_private.catalogue_event_tag_documents'::regclass, true);
  venue_anchor constant text := 'v.accessibility_notes, api_private.catalogue_tag_translations(v.description_i18n)';
  event_anchor constant text := 'e.accessibility_notes, api_private.catalogue_tag_translations(e.title_i18n)';
begin
  if cardinality(string_to_array(venue_view, venue_anchor)) <> 2
    or cardinality(string_to_array(event_view, event_anchor)) <> 2 then
    raise exception 'Catalogue source document definitions changed';
  end if;

  execute 'create or replace view api_private.catalogue_search_tag_documents as ' ||
    replace(venue_view, venue_anchor, $venue$v.accessibility_notes,
      api_private.catalogue_recovered_publisher_text('venue', v.id,
        jsonb_build_array(v.name, v.city, v.address), v.description),
      api_private.catalogue_tag_translations(v.description_i18n)$venue$);

  execute 'create or replace view api_private.catalogue_event_tag_documents as ' ||
    replace(event_view, event_anchor, $event$e.accessibility_notes,
      api_private.catalogue_recovered_publisher_text('event', e.id,
        jsonb_build_array(e.title, extract(epoch from e.start_date), e.city, e.address), e.description),
      api_private.catalogue_tag_translations(e.title_i18n)$event$);
end
$views$;
