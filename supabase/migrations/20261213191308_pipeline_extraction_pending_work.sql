create index if not exists ingestion_staging_extract_run_pending_idx
 on public.ingestion_staging(pipeline_run_id,target_table,created_at,id)
 where enrichment_status='pending' and disposition='pending' and normalized_data is not null;
alter function public.stage_lavenderatlas_batch(uuid,jsonb) set statement_timeout='45s';

-- Public claim link explicitly supports declining without account creation.
-- Only a SHA-256 hash of a random 256-bit bearer token selects the invitation.
-- Verified caller: src/hooks/useListingClaimInvitation.ts useListingClaimInvitationAction.
do $$
declare definition text:=pg_get_functiondef('public.anon_function_exposure()'::regprocedure);
begin
 if position('''decline_listing_claim_invitation''' in definition)=0 then
  if position('''match_content_embeddings''' in definition)=0 then
   raise exception 'anon exposure allowlist anchor missing';
  end if;
  execute replace(definition,'''match_content_embeddings''',
   '''decline_listing_claim_invitation'', -- public token decline: src/hooks/useListingClaimInvitation.ts
      ''match_content_embeddings''');
 end if;
end $$;
notify pgrst,'reload schema';
