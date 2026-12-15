-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215170859 with no repo file — the signature of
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
-- Tag reviews lost their label and saved publisher URL at the public projector.
-- Expose only named public fields, and let the existing Jev gate assess an
-- assignment from the governed vocabulary. No glossary creation or human review.
set local lock_timeout='5s';

create function api_private.tag_review_automation_context(p_id uuid,p_lock boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare s public.tag_suggestions;t public.unified_tags;e jsonb;tbl text;eligible boolean:=false;
begin
 perform api_private.assert_jev_internal();
 if p_lock then select * into s from public.tag_suggestions where id=p_id for update;
 else select * into s from public.tag_suggestions where id=p_id;end if;
 if not found or s.status<>'pending' or s.source<>'entity-tag-rules-v1' or s.reason is distinct from 'Source evidence requires review'
  or s.reviewed_by is not null or s.reviewed_at is not null
  or coalesce(jsonb_typeof(s.metadata),'null') not in('null','object')
  or coalesce(s.metadata,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker','review_resolution']
  or exists(select 1 from public.review_queue held where held.entity_type in('tag_suggestion','tag_suggestions')
   and held.entity_id=p_id and held.status='pending' and (held.resolved_by is not null or coalesce(held.details,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
 then return jsonb_build_object('blocker','protected_review');end if;
 tbl:=case s.entity_type when 'event' then 'events' when 'venue' then 'venues' when 'organization' then 'organizations' end;
 if tbl is null then return jsonb_build_object('blocker','protected_review');end if;
 e:=api_private.jev_record(tbl,s.entity_id,p_lock);
 if e is null or e->>'duplicate_of_id' is not null or not public.entity_tag_entity_visible(s.entity_type,s.entity_id)
  or (tbl='events' and not coalesce(e->>'is_public'='true' and e->>'review_status' in('approved','auto') and e->>'status'='active',false))
  or (tbl='venues' and not coalesce(e->>'seo_indexable'='true' and e->>'review_status'='approved' and e->>'closed_at' is null,false))
  or (tbl='organizations' and e->>'status' is distinct from 'active')
  or coalesce(e#>'{field_provenance,tags}','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']
  or lower(coalesce(e#>>'{field_provenance,tags,source}','')) in('human','manual','user','admin')
 then return jsonb_build_object('blocker','protected_review');end if;
 if p_lock then select * into t from public.unified_tags where id=s.tag_id for share;
 else select * into t from public.unified_tags where id=s.tag_id;end if;
 if p_lock then perform 1 from public.entity_tag_rules where tag_id=t.id for share;end if;
 eligible:=coalesce(t.status='active' and t.merged_into_id is null and public.resolve_entity_tag(t.slug)=t.id
  and exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)
  and not exists(select 1 from public.tag_suggestions rejected where rejected.entity_id=s.entity_id
   and rejected.entity_type in(s.entity_type,tbl) and rejected.tag_id=t.id and rejected.status='rejected'),false);
 return jsonb_build_object('table',tbl,'storage_type',case when s.entity_type='venue' then 'venues' else s.entity_type end,'eligible',eligible,
  'proposal',jsonb_build_object('field','tags','source_url',s.metadata->>'source_url','proposed_value',jsonb_build_object(
   'canonical_id',s.tag_id,'name',left(coalesce(t.name,s.suggested_tag_name,s.suggested_name,s.suggested_slug),256),
   'quote',left(s.metadata->>'excerpt',1000),'source','Unverified proposal; verify against fetched publisher evidence')),
  'canonical',case when t.id is not null then api_private.jev_public_record(to_jsonb(t)) else null end,
  'candidates',case when eligible then jsonb_build_array(jsonb_build_object('id','approve_tag','action','approve',
   'payload',jsonb_build_object('tag_id',t.id),'explanation','Assign the existing canonical tag '||t.name||
    ' only when publisher evidence establishes this exact activity, service, facility or community theme for this public record. Incidental mentions, negation and another entity are insufficient. No private identity, ownership, safety or accessibility claims.')) else '[]'::jsonb end);
end $fn$;
revoke all on function api_private.tag_review_automation_context(uuid,boolean) from public,anon,authenticated;
grant execute on function api_private.tag_review_automation_context(uuid,boolean) to service_role;

do $context$
declare d text;
 anchor text:=$a$select coalesce(jsonb_agg(distinct x),'[]') into urls from ($a$;
 url_anchor text:=$a$union all select to_jsonb(e->>'website') where e->>'website'$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
  or (length(d)-length(replace(d,url_anchor,'')))/length(url_anchor)<>1
 then raise exception 'Tag evidence context anchors changed';end if;
 d:=replace(d,anchor,$a$if q='tags' then
  rawrel:=api_private.tag_review_automation_context((c.item->>'id')::uuid,p_lock);
  if rawrel->>'blocker' is not null then
   return jsonb_build_object('item',c.item-'reporter_id','record',null,'proposal',null,'related','{}'::jsonb,
    'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(full_input::text),'blocker',rawrel->>'blocker');
  end if;
  s:=s||(rawrel->'proposal');rel:=rel||jsonb_build_object('canonical',rawrel->'canonical');
  candidates:=candidates||(rawrel->'candidates');full_input:=full_input||jsonb_build_object('tag_automation',rawrel);
 end if;
 $a$||anchor);
 execute replace(d,url_anchor,$a$union all select to_jsonb(s->>'source_url') where q='tags' and s->>'source_url' like 'https://%'
 $a$||url_anchor);
end $context$;

create function api_private.apply_source_reviewed_tag(p_id uuid,p_tag_id uuid,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare ctx jsonb;s public.tag_suggestions;t public.unified_tags;before_record jsonb;after_record jsonb;
 before_source jsonb;after_source jsonb;expected_tags jsonb;assignment_before jsonb;assignment_after jsonb;
 other_assignments jsonb;other_venue_assignments jsonb;
 previous_mode text:=coalesce(current_setting('app.entity_tag_mode',true),'');
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if not exists(select 1 from public.admin_automations where slug='review_jev' and enabled)
 then raise exception 'Review automation paused';end if;
 ctx:=api_private.tag_review_automation_context(p_id,true);
 if ctx->>'eligible' is distinct from 'true' or ctx->>'blocker' is not null then raise exception 'Tag approval is protected or unsupported';end if;
 select * into strict s from public.tag_suggestions where id=p_id;
 if s.tag_id is distinct from p_tag_id then raise exception 'Canonical tag changed';end if;
 select * into strict t from public.unified_tags where id=p_tag_id;
 before_source:=to_jsonb(s);before_record:=api_private.jev_record(ctx->>'table',s.entity_id,true);
 if exists(select 1 from public.unified_tag_assignments a where a.tag_id=p_tag_id and a.entity_id=s.entity_id
  and a.entity_type in(s.entity_type,ctx->>'table') and a.entity_type<>ctx->>'storage_type')
 then raise exception 'Legacy assignment namespace requires reconciliation';end if;
 select to_jsonb(a) into assignment_before from public.unified_tag_assignments a
  where a.tag_id=p_tag_id and a.entity_id=s.entity_id and a.entity_type=ctx->>'storage_type' for update;
 select coalesce(jsonb_agg(to_jsonb(a) order by a.tag_id,a.entity_type),'[]') into other_assignments
  from public.unified_tag_assignments a where a.entity_id=s.entity_id and a.entity_type in(s.entity_type,ctx->>'table') and a.tag_id<>p_tag_id;
 if s.entity_type='venue' then
  select coalesce(jsonb_agg(to_jsonb(a) order by a.tag_id),'[]') into other_venue_assignments
   from public.venue_tag_assignments a where a.venue_id=s.entity_id and a.tag_id<>p_tag_id;
 end if;
 select jsonb_agg(slug order by slug) into expected_tags from (
  select distinct value slug from jsonb_array_elements_text(coalesce(before_record->'tags','[]'))
  union select t.slug) labels;
 -- Native trusted rebuild mode retains the existing array while the tag writer
 -- validates canonical tags, explicit removals and contradictory source text.
 perform set_config('app.entity_tag_mode','legacy',true);
 execute format('update public.%I set tags=array(select jsonb_array_elements_text($1)) where id=$2',ctx->>'table')
  using expected_tags,s.entity_id;
 perform set_config('app.entity_tag_mode',previous_mode,true);
 after_record:=api_private.jev_record(ctx->>'table',s.entity_id);
 if after_record->'tags' is distinct from expected_tags
  or after_record-array['tags','enrichment_status','updated_at'] is distinct from before_record-array['tags','enrichment_status','updated_at']
  or (after_record->'enrichment_status')-'tagging_v1' is distinct from (before_record->'enrichment_status')-'tagging_v1'
 then raise exception 'Native tag writer refused exact assignment or changed unrelated facts';end if;
 if other_assignments is distinct from (select coalesce(jsonb_agg(to_jsonb(a) order by a.tag_id,a.entity_type),'[]')
   from public.unified_tag_assignments a where a.entity_id=s.entity_id and a.entity_type in(s.entity_type,ctx->>'table') and a.tag_id<>p_tag_id)
  or (s.entity_type='venue' and other_venue_assignments is distinct from (select coalesce(jsonb_agg(to_jsonb(a) order by a.tag_id),'[]')
   from public.venue_tag_assignments a where a.venue_id=s.entity_id and a.tag_id<>p_tag_id))
 then raise exception 'Native tag writer changed unrelated assignments';end if;
 -- Keep any existing reviewed assignment and its provenance intact.
 if assignment_before is null then
  update public.unified_tag_assignments set assignment_source='jev-review-v1',assignment_context=p_note,
   evidence=jsonb_build_object('source_url',s.metadata->>'source_url','proposal_id',s.id,'human_reviewed',false,'at',now())
   where tag_id=p_tag_id and entity_id=s.entity_id and entity_type=ctx->>'storage_type' and reviewed_at is null;
 end if;
 select to_jsonb(a) into assignment_after from public.unified_tag_assignments a
  where a.tag_id=p_tag_id and a.entity_id=s.entity_id and a.entity_type=ctx->>'storage_type';
 if assignment_after is null or (assignment_before is not null and assignment_after is distinct from assignment_before)
 then raise exception 'Native assignment missing or existing provenance changed';end if;
 update public.tag_suggestions set status='auto_approved',reviewed_at=now(),metadata=coalesce(metadata,'{}')||jsonb_build_object(
  'review_resolution',jsonb_build_object('policy','source_reviewed_tag:v1','at',now(),'human_reviewed',false,'note',p_note))
  where id=p_id returning to_jsonb(tag_suggestions) into after_source;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
  values('tag_suggestion',p_id,'source_reviewed_tag:v1',
   jsonb_build_object('proposal',before_source,'record',before_record,'assignment',assignment_before),
   jsonb_build_object('proposal',after_source,'record',after_record,'assignment',assignment_after));
 return jsonb_build_object('ok',true,'tag_id',p_tag_id,'entity_id',s.entity_id);
exception when others then
 perform set_config('app.entity_tag_mode',previous_mode,true);raise;
end $fn$;
revoke all on function api_private.apply_source_reviewed_tag(uuid,uuid,text) from public,anon,authenticated;
grant execute on function api_private.apply_source_reviewed_tag(uuid,uuid,text) to service_role;

do $apply$
declare d text;anchor text:=$a$elsif q='tags' and a='reject' then$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then raise exception 'Native tag decision branch changed';end if;
 execute replace(d,anchor,$a$elsif q='tags' and a='approve' and k->>'id'='approve_tag' then
 r:=api_private.apply_source_reviewed_tag(i,(k#>>'{payload,tag_id}')::uuid,note);
 $a$||anchor);
end $apply$;

-- Revisit machine jobs affected by the missing context; never replay a decision.
with eligible as (
 select j.case_id,to_jsonb(j) before_job from public.admin_review_automation_jobs j
 join public.admin_review_cases c on c.id=j.case_id where c.active and c.item->>'queue_type'='tags'
  and j.fingerprint=c.fingerprint and j.status='blocked'
  and j.review_block_reason in('missing_source_url','missing_source','insufficient_confidence')
  and exists(select 1 from public.tag_suggestions s where s.id=(c.item->>'id')::uuid
   and s.status='pending' and s.source='entity-tag-rules-v1' and s.reviewed_by is null and s.reviewed_at is null
   and not(coalesce(s.metadata,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker','review_resolution']))
 for update of j skip locked
), changed as (
 update public.admin_review_automation_jobs j set status='queued',next_attempt_at=now(),lease_token=null,lease_expires_at=null,
  outcome=jsonb_build_object('reason','policy_changed','retry_policy','tag_evidence:v1','previous_outcome',j.outcome),updated_at=now()
 from eligible old where j.case_id=old.case_id returning j.case_id,old.before_job,to_jsonb(j) after_job
)
insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 select 'review_automation_job',case_id,'tag_evidence_retry:v1',before_job,after_job from changed;
;
