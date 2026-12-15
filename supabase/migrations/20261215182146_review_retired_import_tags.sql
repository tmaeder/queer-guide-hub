-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215182146 with no repo file — the signature of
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
-- Respect existing vocabulary retirements instead of proposing those exact
-- imported slugs as new terms. No semantic matching or taxonomy changes.
set local lock_timeout='5s';
create function api_private.retired_import_tag(p_type text,p_id uuid,p_label text,p_lock boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare t public.unified_tags;e jsonb;tbl text;
begin
 tbl:=case p_type when 'venue' then 'venues' when 'event' then 'events' when 'organization' then 'organizations' end;
 if tbl is null or p_label is null then return null;end if;
 if p_lock then select * into t from public.unified_tags where slug=p_label for share skip locked;
 else select * into t from public.unified_tags where slug=p_label;end if;
 if not found or not coalesce(t.status='deprecated' and t.merged_into_id is null and not t.restoration_review_required
  and nullif(btrim(t.deprecation_reason),'') is not null,false)
  or coalesce(t.enrichment_status,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']
  or public.resolve_entity_tag(p_label) is not null then return null;end if;
 execute format('select to_jsonb(e) from public.%I e where id=$1%s',tbl,
  case when p_lock then ' for share skip locked' else '' end) into e using p_id;
 if e is null or e->>'duplicate_of_id' is not null or not public.entity_tag_entity_visible(p_type,p_id)
  or (tbl='venues' and not coalesce(e->>'seo_indexable'='true' and e->>'review_status'='approved' and e->>'closed_at' is null,false))
  or (tbl='events' and not coalesce(e->>'is_public'='true' and e->>'review_status' in('approved','auto') and e->>'status'='active',false))
  or (tbl='organizations' and e->>'status' is distinct from 'active')
  or coalesce(e#>'{field_provenance,tags}','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']
  or lower(coalesce(e#>>'{field_provenance,tags,source}','')) in('human','manual','user','admin')
  or coalesce(e#>'{enrichment_status,tagging_v1,manual_added}','[]') ? p_label
 then return null;end if;
 return jsonb_build_object('policy','retired_import_tag:v1','entity_type',p_type,'entity_id',p_id,
  'retired_tag_id',t.id,'raw_label',p_label,'retirement_reason',t.deprecation_reason,
  'record_hash',md5(e::text),'retired_tag_hash',md5(to_jsonb(t)::text));
end $fn$;
revoke all on function api_private.retired_import_tag(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function api_private.retired_import_tag(text,uuid,text,boolean) to service_role;

do $producer$
declare d text;anchor text:='AND (api_private.redundant_location_tag(p_type,p_id,p_label) IS NOT NULL';
 policy_anchor text:=$a$in('reviewed_location_redirect:v1','country_import_marker:v1')$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
  or (length(d)-length(replace(d,policy_anchor,'')))/length(policy_anchor)<>3
 then raise exception 'Entity tag producer contract changed';end if;
 d:=replace(d,anchor,'AND ((p_metadata->>''raw_label''=p_label AND api_private.retired_import_tag(p_type,p_id,p_label) IS NOT NULL)
  OR api_private.redundant_location_tag(p_type,p_id,p_label) IS NOT NULL');
 execute replace(d,policy_anchor,$a$in('reviewed_location_redirect:v1','country_import_marker:v1','retired_import_tag:v1')$a$);
end $producer$;

create function api_private.reconcile_retired_import_tags(p_batch integer default 10,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;proof jsonb;after_source jsonb;case_row record;after_case jsonb;n integer:=0;closed integer:=0;
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_retired_import_tags'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in select s.*,to_jsonb(s) old_source from public.tag_suggestions s
  join public.unified_tags t on t.slug=s.suggested_tag_name and t.status='deprecated'
   and t.merged_into_id is null and not t.restoration_review_required
  where s.status='pending' and s.source='entity-tag-rules-v1' and s.tag_id is null
   and s.reviewed_by is null and s.reviewed_at is null and s.reason='Source evidence requires review'
   and s.metadata->>'origin'='imported-tag' and s.metadata->>'raw_label'=s.suggested_tag_name
   and not(coalesce(s.metadata,'{}') ?| array['review_resolution','manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and api_private.retired_import_tag(s.entity_type,s.entity_id,s.suggested_tag_name) is not null
   and not exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions')
    and q.entity_id=s.id and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  order by s.created_at,s.id limit greatest(0,least(coalesce(p_batch,0),100)) for update of s skip locked
 loop
  proof:=api_private.retired_import_tag(r.entity_type,r.entity_id,r.suggested_tag_name,true);
  if proof is null or exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions')
   and q.entity_id=r.id and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  then continue;end if;
  n:=n+1;
  if p_dry_run is distinct from false then continue;end if;
  update public.tag_suggestions s set status='rejected',reviewed_at=now(),
   reason='auto-resolution: imported label belongs to existing retired vocabulary',
   metadata=s.metadata||jsonb_build_object('review_resolution',proof||jsonb_build_object('at',now(),
    'human_reviewed',false,'scope','Retired vocabulary proposal only; no record or taxonomy fact verified or changed'))
   where s.id=r.id returning to_jsonb(s) into after_source;
  if after_source-array['status','reviewed_at','reason','metadata'] is distinct from
    r.old_source-array['status','reviewed_at','reason','metadata']
   or (after_source->'metadata')-'review_resolution' is distinct from r.old_source->'metadata'
   or api_private.retired_import_tag(r.entity_type,r.entity_id,r.suggested_tag_name,true) is distinct from proof
  then raise exception 'Retired import cleanup changed existing facts %',r.id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('tag_suggestion',r.id,'retired_import_tag:v1',r.old_source,after_source);
  for case_row in select c.* from public.admin_review_cases c where c.active and c.family='record'
   and c.item->>'queue_type'='tags' and c.item->>'id'=r.id::text and jsonb_array_length(c.members)=1
   and c.members#>>'{0,queue_type}'='tags' and c.members#>>'{0,id}'=r.id::text
   for update of c skip locked
  loop
   if public.admin_review_item('tags',r.id) is not null then continue;end if;
   update public.admin_review_cases set active=false,updated_at=now() where id=case_row.id
    returning to_jsonb(admin_review_cases) into after_case;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',case_row.id,'retired_import_tag_case:v1',to_jsonb(case_row),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run is distinct from false,'redundant_proposals',n,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_retired_import_tags(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_retired_import_tags(integer,boolean) to service_role;
do $hook$
declare d text;anchor text:=$a$jsonb_build_object('dry_run',p_dry_run,$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
 then raise exception 'Automatic review resolution return changed';end if;
 execute replace(d,anchor,'jsonb_build_object(''retired_import_tags'',api_private.reconcile_retired_import_tags(least(v_limit,5),p_dry_run)) || '||anchor);
end $hook$;

;

