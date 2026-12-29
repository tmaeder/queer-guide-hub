-- Keep the UNION cheap so Postgres can page before calculating links and tags.
CREATE OR REPLACE VIEW public.admin_media_unified WITH (security_invoker = true) AS
SELECT m.id, m.source_type, m.display_name, m.url, m.thumbnail_url, m.width, m.height,
    m.file_size, m.mime_type, m.format, m.source, m.license, m.attribution, m.alt_text,
    m.alt_text_i18n, m.caption_i18n, m.phash, m.content_hash, m.is_flagged, m.flagged_reason,
    m.asset_status, m.optimization_status, m.metadata, m.created_at, m.updated_at, m.uploaded_by,
    m.storage_path, m.bucket_name, m.starred,
    CASE WHEN m.source_type = 'image_asset' THEN
      (SELECT count(*)::integer FROM public.image_asset_links l WHERE l.asset_id = m.id)
    ELSE
      (SELECT count(*)::integer FROM public.cms_content_media c WHERE c.media_id = m.id) +
      (SELECT count(*)::integer FROM public.cms_media_attachments a WHERE a.media_id = m.id)
    END AS usage_count,
    CASE WHEN m.source_type = 'image_asset' THEN
      (SELECT array_agg(DISTINCT l.entity_type) FROM public.image_asset_links l WHERE l.asset_id = m.id)
    ELSE ARRAY[]::text[] END AS entity_types,
    m.access_level, m.brand_category, m.version, m.version_group_id,
    (SELECT array_agg(t.slug ORDER BY t.slug)
       FROM public.unified_tag_assignments a JOIN public.unified_tags t ON t.id = a.tag_id
      WHERE a.entity_id = m.id AND a.entity_type = m.source_type) AS tags,
    m.template_status
FROM (
SELECT ia.id,
    'image_asset'::text AS source_type,
    COALESCE(NULLIF(ia.alt_text, ''::text),
        CASE
            WHEN ia.url ~~ 'data:image/svg+xml%'::text THEN 'SVG Gradient Placeholder'::text
            WHEN ia.url ~~ 'data:%'::text THEN 'Embedded Data URI'::text
            ELSE split_part(ia.url, '/'::text, '-1'::integer)
        END) AS display_name,
    ia.url,
    ia.thumbnail_url,
    ia.width,
    ia.height,
    ia.bytes AS file_size,
    COALESCE('image/'::text || ia.format, 'image/jpeg'::text) AS mime_type,
    ia.format,
    ia.source,
    ia.license,
    ia.attribution,
    ia.alt_text,
    NULL::jsonb AS alt_text_i18n,
    NULL::jsonb AS caption_i18n,
    ia.phash,
    ia.content_hash,
    ia.is_flagged,
    ia.flagged_reason,
    ia.status AS asset_status,
    COALESCE(ia.optimization_status, 'pending'::text) AS optimization_status,
    ia.metadata,
    ia.created_at,
    ia.updated_at,
    NULL::uuid AS uploaded_by,
    NULL::text AS storage_path,
    NULL::text AS bucket_name,
    ia.starred,
    ia.access_level,
    ia.brand_category,
    ia.version,
    ia.version_group_id,
    ia.template_status
   FROM public.image_assets ia
  WHERE ia.status = 'active'::text
UNION ALL
 SELECT cm.id,
    'cms_media'::text AS source_type,
    cm.original_filename AS display_name,
        CASE
            WHEN cm.storage_path IS NOT NULL AND cm.storage_bucket = 'cms-media'::text THEN 'https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/public/cms-media/'::text || cm.storage_path
            WHEN cm.storage_path IS NULL THEN cm.source_url
            ELSE NULL::text
        END AS url,
    NULL::text AS thumbnail_url,
    cm.width,
    cm.height,
    cm.file_size,
    cm.mime_type,
    split_part(cm.mime_type, '/'::text, 2) AS format,
    COALESCE(cm.external_source, 'upload'::text) AS source,
    cm.license,
    cm.attribution,
    cm.alt_text ->> 'en'::text AS alt_text,
    cm.alt_text AS alt_text_i18n,
    cm.caption AS caption_i18n,
    NULL::text AS phash,
    NULL::text AS content_hash,
    false AS is_flagged,
    NULL::text AS flagged_reason,
    'active'::text AS asset_status,
    'not_optimized'::text AS optimization_status,
    '{}'::jsonb AS metadata,
    cm.created_at,
    cm.created_at AS updated_at,
    cm.uploaded_by,
    cm.storage_path,
    cm.storage_bucket AS bucket_name,
    cm.starred,
    cm.access_level,
    cm.brand_category,
    cm.version,
    cm.version_group_id,
    cm.template_status
   FROM public.cms_media cm
) m;
