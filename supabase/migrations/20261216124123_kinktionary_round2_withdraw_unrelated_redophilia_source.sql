-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- Withdraw an unrelated source previously attached by this automated research.
set local statement_timeout='60s';
update public.unified_tags set enrichment_status=coalesce(enrichment_status,'{}'::jsonb)||jsonb_build_object(
 'kinktionary_round2_source_correction_20261216',jsonb_build_object(
  'reason','Unrelated spelling in a legal document does not establish the intended label meaning.',
  'automated',true,'human_reviewed',false,'withdrawn_sources',coalesce((
   select jsonb_agg(jsonb_build_object('url',s.source_url,'source_type',s.source_type,'previous_claim',s.claim_summary))
   from public.tag_sources s where s.tag_id=unified_tags.id
    and s.source_type='editorial:kinktionary-independent-research-20261216'
    and s.source_url like 'https://rsbcrsc.net/%'), '[]'::jsonb))),updated_at=now()
where slug='redophilia';
delete from public.tag_sources s using public.unified_tags t
where s.tag_id=t.id and t.slug='redophilia'
 and s.source_type='editorial:kinktionary-independent-research-20261216'
 and s.source_url like 'https://rsbcrsc.net/%';
