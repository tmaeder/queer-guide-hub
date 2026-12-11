-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261211200518 with no repo file — the signature of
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
-- Independent integrity checks do not reuse duplicate candidate heuristics.
create function public.run_content_identity_audit() returns jsonb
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
 'missing_source_links',(select count(*) from api_private.content_identity_cache i where i.source_slug not in ('unknown','manual') and i.source_entity_id is not null and case i.entity_type when 'event' then not exists(select 1 from public.event_sources s where s.event_id=i.entity_id) else not exists(select 1 from public.venue_sources s where s.venue_id=i.entity_id) end)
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

create function api_private.unicode_identity_key(value text) returns text language sql immutable parallel safe as $$select pg_catalog.lower(pg_catalog.regexp_replace(extensions.unaccent(coalesce(value,'')),'[^[:alnum:]]','','g'))$$;
revoke all on function api_private.unicode_identity_key(text) from public,anon,authenticated;

create function public.review_multilingual_event_batch(p_batch_size integer default 2000,p_review_cap integer default 50,p_dry_run boolean default false) returns jsonb
language plpgsql security definer set search_path='' set jit='off' as $$
declare state api_private.dedup_cleanup_state;ids uuid[];last_id uuid;n integer;r record;q public.dedup_review_queue;queued integer:=0;examined integer:=0;result jsonb;run_id bigint;automation_id uuid;begin
 perform public.assert_admin_or_internal();
 if not pg_try_advisory_xact_lock(hashtextextended('multilingual-event-review',81211)) then return '{"skipped":"already_running"}'::jsonb;end if;
 select id into automation_id from public.admin_automations where slug='multilingual_event_review' and enabled;
 if not p_dry_run and automation_id is null then return '{"skipped":"paused"}'::jsonb;end if;
 select * into state from api_private.dedup_cleanup_state where entity_type='translation_review' for update;
 select array_agg(entity_id),max(entity_id::text)::uuid,count(*) into ids,last_id,n from(select entity_id from api_private.content_identity_cache where entity_type='event' and (state.cursor_id is null or entity_id>state.cursor_id) order by entity_id limit least(greatest(p_batch_size,1),2000))s;
 if not p_dry_run then
  insert into api_private.dedup_cleanup_state(entity_type,cycle_started_at) values('translation_review',clock_timestamp()) on conflict do nothing;
  insert into public.admin_automation_runs(automation_id,automation_slug,status,items_examined) values(automation_id,'multilingual_event_review','running',n) returning id into run_id;
 end if;
 begin
 for r in
  with anchors as materialized(select i.*,e.title_i18n from api_private.content_identity_cache i join public.events e on e.id=i.entity_id where i.entity_type='event' and i.entity_id=any(ids)),
  translations as materialized(select a.entity_id,a.city_id,a.start_date,a.document,alias.value#>>'{}' translated from anchors a cross join lateral (select value from jsonb_each(case when jsonb_typeof(a.title_i18n)='object' then a.title_i18n else '{}' end) where jsonb_typeof(value)='string' order by key limit 12) alias),
  candidates as(select distinct a.entity_id aid,b.entity_id bid,md5(a.translated) translation_fingerprint,a.document ad,b.document bd from translations a join api_private.content_identity_cache b on b.entity_type='event' and a.city_id=b.city_id and a.start_date=b.start_date and a.entity_id<>b.entity_id
   where length(api_private.unicode_identity_key(a.translated))>=5 and api_private.unicode_identity_key(a.translated)=api_private.unicode_identity_key(b.document->>'title')
    and api_private.unicode_identity_key(a.document->>'title')<>api_private.unicode_identity_key(b.document->>'title')
    and coalesce((a.document->>'venue_id' is not null and a.document->>'venue_id'=b.document->>'venue_id') or (nullif(api_private.unicode_identity_key(a.document->>'venue_name'),'') is not null and api_private.unicode_identity_key(a.document->>'venue_name')=api_private.unicode_identity_key(b.document->>'venue_name')),false)
    and not api_private.event_identity_conflicts(a.document,b.document)
    and a.document->>'parent_event_id' is distinct from b.entity_id::text and b.document->>'parent_event_id' is distinct from a.entity_id::text
    and (a.document->>'parent_event_id' is null or b.document->>'parent_event_id' is null or a.document->>'parent_event_id'=b.document->>'parent_event_id'))
  select * from candidates order by aid,bid limit least(greatest(p_review_cap,0),100)
 loop
  examined:=examined+1;
  select * into q from public.dedup_review_queue where entity_type='event' and least(keep_id,drop_id)=least(r.aid,r.bid) and greatest(keep_id,drop_id)=greatest(r.aid,r.bid) limit 1;
  if found and (q.status='approved' or (q.status='rejected' and (q.decision_kind='human_distinct' or q.cluster->>'translation_fingerprint'=r.translation_fingerprint))) then continue;end if;
  if not p_dry_run then
   if q.id is null then
    insert into public.dedup_review_queue(entity_type,keep_id,drop_id,confidence,reason,source,cluster) values('event',r.aid,r.bid,0.84,'multilingual_translation_identity','independent-quality-audit',jsonb_build_object('auto_eligible',false,'translation_fingerprint',r.translation_fingerprint)) on conflict do nothing;
   else
    update public.dedup_review_queue set status='open',cluster=cluster||jsonb_build_object('auto_eligible',false,'translation_fingerprint',r.translation_fingerprint) where id=q.id;
   end if;
  end if;
  queued:=queued+1;
 end loop;
 result:=jsonb_build_object('scope','bounded_batch','records_scanned',n,'candidates_examined',examined,'review_candidates',queued,'dry_run',p_dry_run);
 if not p_dry_run then
  update api_private.dedup_cleanup_state set cursor_id=case when n<least(greatest(p_batch_size,1),2000) then null else last_id end,last_success_at=clock_timestamp(),cycle_completed_at=case when n<least(greatest(p_batch_size,1),2000) then clock_timestamp() else cycle_completed_at end,last_result=result,records_scanned=records_scanned+n,consecutive_failures=0 where entity_type='translation_review';
  update public.admin_automation_runs set status='success',finished_at=clock_timestamp(),summary=result,items_changed=queued where id=run_id;
  update public.admin_automations set last_run_at=clock_timestamp(),last_run_status='success',consecutive_failures=0 where id=automation_id;
 end if;
 exception when query_canceled or others then
  result:=jsonb_build_object('error',SQLERRM,'cursor_advanced',false);
  if not p_dry_run then
   update api_private.dedup_cleanup_state set consecutive_failures=consecutive_failures+1,last_result=result where entity_type='translation_review';
   update public.admin_automation_runs set status='error',finished_at=clock_timestamp(),error=SQLERRM,summary=result where id=run_id;
   update public.admin_automations set last_run_at=clock_timestamp(),last_run_status='error',consecutive_failures=consecutive_failures+1 where id=automation_id;
  end if;
 end;
 return result;
end$$;
revoke all on function public.review_multilingual_event_batch(integer,integer,boolean) from public,anon;
grant execute on function public.review_multilingual_event_batch(integer,integer,boolean) to authenticated,service_role;

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,action,schedule,lifecycle_state,can_run_now,can_dry_run) values
 ('content_identity_audit','Independent content integrity audit','Checks source collisions, geography, coordinates, redirects, search, references and merge-field coverage.','system',true,'{"type":"schedule"}', '{"type":"rpc","fn":"run_content_identity_audit","jobname":"content_identity_audit"}','23 3 * * *','active',true,false),
 ('multilingual_event_review','Multilingual event identity review','Independent translated-title review; never auto-merges translation candidates.','system',true,'{"type":"schedule"}','{"type":"rpc","fn":"review_multilingual_event_batch","jobname":"multilingual_event_review"}','13,43 * * * *','active',true,true)
 on conflict(slug) do update set action=excluded.action,schedule=excluded.schedule;
select cron.schedule('content_identity_audit','23 3 * * *',$job$set statement_timeout='90s';select public.run_content_identity_audit();$job$);
select cron.schedule('multilingual_event_review','13,43 * * * *',$job$set statement_timeout='45s';select public.review_multilingual_event_batch();$job$);
;
