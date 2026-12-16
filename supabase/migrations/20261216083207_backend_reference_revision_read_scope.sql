-- Match revision visibility to the admin-only content editors. A restrictive
-- policy narrows the existing staff read policy without opening any access.
CREATE POLICY reference_content_revision_read_scope
ON public.content_revisions AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  source_table <> ALL (ARRAY[
    'cultural_nodes', 'cultural_sources', 'cultural_variants', 'cultural_claims',
    'cultural_edges', 'cultural_assignments', 'news_sources'
  ])
  OR (SELECT api_private.has_role_jwt('admin'::public.app_role))
);
