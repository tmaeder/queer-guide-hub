begin;
create temp table _queue_test_target on commit drop as select t.id,t.enrichment_status from public.unified_tags t where t.enrichment_status ? 'kinktionary_research_20261216' and (t.is_adult or t.is_sensitive) and not t.human_reviewed limit 1;
\ir ../migrations/20261216091429_kinktionary_queue_replay_prerequisite.sql
\ir ../migrations/20261216091430_kinktionary_direct_publication_queue_reconciliation.sql
\ir ../migrations/20261216092026_kinktionary_initial_publication_queue_reconciliation.sql
\ir ../migrations/99991797413990_kinktionary_direct_publication_final_view.sql
do $test$ begin
 if exists(select 1 from public.admin_review_src_sensitive_tags q join public.unified_tags t on t.id=q.entity_id where t.enrichment_status ? 'kinktionary_direct_publication') then raise exception 'Published exact copies still queued';end if;
end $test$;
update public.unified_tags set enrichment_status=jsonb_set(enrichment_status,'{kinktionary_direct_publication,copy_hash}','"stale"') where id in(select id from _queue_test_target);
do $test$ begin if not exists(select 1 from public.admin_review_src_sensitive_tags where entity_id in(select id from _queue_test_target)) then raise exception 'Changed copy must reenter queue';end if;end $test$;
update public.unified_tags t set enrichment_status=jsonb_set(t.enrichment_status,'{kinktionary_direct_publication,copy_hash}',to_jsonb(md5(coalesce(t.description,'')||E'\n'||coalesce(t.long_description,''))))||'{"manual_hold":true}'::jsonb where id in(select id from _queue_test_target);
do $test$ begin if not exists(select 1 from public.admin_review_src_sensitive_tags where entity_id in(select id from _queue_test_target)) then raise exception 'Manual hold must remain queued';end if;end $test$;
select 'pass: direct publication clears duplicate queue; changed copy and manual hold return' test_result;
rollback;
