SET LOCAL lock_timeout='2s';
CREATE INDEX IF NOT EXISTS entity_tag_approved_alias_name_ci
 ON public.tag_aliases (lower(btrim(alias_name))) WHERE review_status='approved';
CREATE INDEX IF NOT EXISTS entity_tag_approved_alias_slug_ci
 ON public.tag_aliases (lower(btrim(alias_slug))) WHERE review_status='approved';

