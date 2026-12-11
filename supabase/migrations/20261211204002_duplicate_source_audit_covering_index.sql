create index content_identity_registered_sources on api_private.content_identity_cache(entity_type,entity_id)
 where source_entity_id is not null and source_slug not in ('unknown','manual');
analyze api_private.content_identity_cache;
