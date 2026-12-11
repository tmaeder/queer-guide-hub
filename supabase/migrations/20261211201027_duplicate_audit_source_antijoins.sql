-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261211201027 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Use set-based anti joins rather than a correlated CASE per entity.
-- Independent integrity checks do not reuse duplicate candidate heuristics.
create or replace function public.run_content_identity_audit() returns jsonb
language plpgsql security definer set search_path='' set jit='off' as $$
declare metrics jsonb;result jsonb;run_id bigint;automation_id uuid;begin
 perform public.assert_admin_or_internal();
 if not pg_try_advisory_xact_lock(hashtextextended('content-identity-audit',81211)) then return '{"skipped":"already_running"}'::jsonb;end if;
 select id into automation_id from public.admin_automations where slug='content_identity_audit' and enabled;
 if automation_id is null then return '{"skipped":"paused"}'::jsonb;end if;
 insert into public.admin_automation_runs(automation_id,automation_slug,status) values(automation_id,'content_identity_audit','running') returning id into run_id;
 begin
 select jsonb_build_object(
 'source_identity_collisions',(select count(*) from(select entity_type,source_slug,source_entity_id from api_private.content_identity_cache where source_entity_id is not null and source_slug not in ('unknown','manual') and source_entity_id !~ '^[a-zA-Z_-]+:[^:]+:[^:]+$' group by 1,2,3 having count(*)>1)s),
 'city_country_conflicts',(select count(*) from api_private.content_identity_cache i join public.cities c on c.id=i.city_id where i.country_id is not null and c.country_id is not null and i.country_id<>c.country_id),
 'invalid_coordinates',(select count(*) from public.venues where duplicate_of_id is null and closed_at is null and (latitude not between -90 and 90 or longitude not between -180 and 180 or (latitude=0 and longitude=0)))+(select count(*) from public.events where duplicate_of_id is null and (latitude not between -90 and 90 or longitude not between -180 and 180 or (latitude=0 and longitude=0))),
 'broken_event_redirects',(select count(*) from public.event_slug_redirects r left join public.events e on e.id=r.event_id where e.id is null or e.duplicate_of_id is not null),
 'broken_venue_redirects',(select count(*) from public.venue_slug_redirects r left join public.venues v on v.id=r.venue_id where v.id is null or v.duplicate_of_id is not null),
 'stale_merged_search_documents',(select count(*) from public.search_documents s join public.events e on s.entity_type='event' and s.entity_id=e.id where e.duplicate_of_id is not null)+(select count(*) from public.search_documents s join public.venues v on s.entity_type='venue' and s.entity_id=v.id where v.duplicate_of_id is not null),
 'orphaned_event_sources',(select count(*) from public.event_sources s left join public.events e on e.id=s.event_id where e.id is null),
 'orphaned_venue_sources',(select count(*) from public.venue_sources s left join public.venues v on v.id=s.venue_id where v.id is null),
 'sources_on_merged_records',(select count(*) from public.event_sources s join public.events e on e.id=s.event_id where e.duplicate_of_id is not null)+(select count(*) from public.venue_sources s join public.venues v on v.id=s.venue_id where v.duplicate_of_id is not null),
 'events_on_merged_venues',(select count(*) from public.events e join public.venues v on v.id=e.venue_id where e.duplicate_of_id is null and v.duplicate_of_id is not null),
 'stale_cache_entries',(select count(*) from api_private.content_identity_cache i join public.events e on i.entity_type='event' and e.id=i.entity_id where e.duplicate_of_id is not null or e.review_status='archived' or e.status='archived')+(select count(*) from api_private.content_identity_cache i join public.venues v on i.entity_type='venue' and v.id=i.entity_id where v.duplicate_of_id is not null or v.closed_at is not null or v.review_status='archived'),
 'incomplete_merge_field_policy',case when array['tags','end_date','venue_id']::text[] <@ public.merge_gap_fields('event') and array['tags']::text[] <@ public.merge_gap_fields('venue') then 0 else 1 end,
 'open_review_pairs',(select count(*) from public.dedup_review_queue where entity_type in ('event','venue') and status='open'),
 'missing_source_links',(select count(*) from api_private.content_identity_cache i where i.entity_type='event' and i.source_slug not in ('unknown','manual') and i.source_entity_id is not null and not exists(select 1 from public.event_sources s where s.event_id=i.entity_id))+(select count(*) from api_private.content_identity_cache i where i.entity_type='venue' and i.source_slug not in ('unknown','manual') and i.source_entity_id is not null and not exists(select 1 from public.venue_sources s where s.venue_id=i.entity_id))
 ) into metrics;
 result:=jsonb_build_object('metrics',metrics,'checked_at',clock_timestamp(),'healthy',not exists(select 1 from jsonb_each_text(metrics) m where m.key not in ('open_review_pairs','missing_source_links') and m.value::bigint>0));
 update public.admin_automation_runs set status='success',finished_at=clock_timestamp(),summary=result where id=run_id;
 update public.admin_automations set last_run_at=clock_timestamp(),last_run_status='success',consecutive_failures=0 where id=automation_id;
 if (result->>'healthy')::boolean then
  update public.data_ops_alerts set acked_at=clock_timestamp(),detail=result where fingerprint='content_identity_integrity' and acked_at is null;
 else
  update public.data_ops_alerts set detail=result where fingerprint='content_identity_integrity' and acked_at is null;
  if not found then insert into public.data_ops_alerts(alert_kind,severity,source_slug,fingerprint,detail) values('content_identity_integrity','error','content','content_identity_integrity',result);end if;
 end if;
 exception when query_canceled or others then
  result:=jsonb_build_object('error',SQLERRM,'healthy',false);
  update public.admin_automation_runs set status='error',finished_at=clock_timestamp(),error=SQLERRM,summary=result where id=run_id;
  update public.admin_automations set last_run_at=clock_timestamp(),last_run_status='error',consecutive_failures=consecutive_failures+1 where id=automation_id;
 end;
 return result;
end$$;
revoke all on function public.run_content_identity_audit() from public,anon;
grant execute on function public.run_content_identity_audit() to authenticated,service_role;

;
