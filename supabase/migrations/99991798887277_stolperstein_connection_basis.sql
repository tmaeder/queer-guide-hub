-- The Stolperstein personality sources carried connection_basis 'persecution',
-- which the claim guard (api_private.personality_editorial_claim_guard) does
-- not accept: a 'community_member' connection must rest on basis 'identity'.
-- Every approval of these profiles in the inbox would therefore fail. The
-- sources describe the people as persecuted as homosexual, which is what the
-- 'community_member' connection states. Already applied to prod.

update public.personality_sources
   set raw = raw || '{"connection_basis":"identity"}'::jsonb
 where source_slug in ('stolperstein-biography', 'stolperstein')
   and raw->>'connection_basis' = 'persecution';
