set lock_timeout='2s';
create index if not exists ingestion_staging_personality_pending_count_idx
 on public.ingestion_staging(id) where entity_type='personality' and disposition='pending';
create index if not exists ai_suggestions_tag_proposals_fifo_idx
 on public.ai_suggestions(id) where suggestion_type='tag' and entity_id is null;

create or replace function public.pending_personality_staging_count()
returns bigint language sql stable set search_path='' set statement_timeout='30s' as $$
 select count(*) from public.ingestion_staging where entity_type='personality' and disposition='pending';
$$;
revoke all on function public.pending_personality_staging_count() from public,anon,authenticated;
grant execute on function public.pending_personality_staging_count() to service_role;
reset lock_timeout;
notify pgrst,'reload schema';
