-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215181044 with no repo file — the signature of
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
-- Exact country-code import markers duplicate existing venue geography, not
-- public vocabulary. Retire the machine proposal without changing either fact.
set local lock_timeout='5s';
create function api_private.redundant_country_import_marker(p_type text,p_id uuid,p_label text,p_lock boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare e jsonb;c jsonb;
begin
 if p_type is distinct from 'venue' or p_label !~ '^[a-z]{2}-venue$' then return null;end if;
 if p_lock then select to_jsonb(v) into e from public.venues v where id=p_id for share skip locked;
 else select to_jsonb(v) into e from public.venues v where id=p_id;end if;
 if e is null or e->>'duplicate_of_id' is not null or not public.entity_tag_entity_visible('venue',p_id)
  or not coalesce(e->>'review_status'='approved' and e->>'seo_indexable'='true'
   and e->>'safety_gated'='false' and e->>'closed_at' is null,false)
  or coalesce(e#>'{field_provenance,tags}','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']
  or lower(coalesce(e#>>'{field_provenance,tags,source}','')) in('human','manual','user','admin')
  or coalesce(e#>'{enrichment_status,tagging_v1,manual_added}','[]') ? p_label
 then return null;end if;
 if p_lock then select to_jsonb(x) into c from public.countries x where id=(e->>'country_id')::uuid for share skip locked;
 else select to_jsonb(x) into c from public.countries x where id=(e->>'country_id')::uuid;end if;
 if c is null or c->>'duplicate_of_id' is not null or coalesce(c->>'shell_status','real')<>'real'
  or p_label is distinct from lower(c->>'code')||'-venue'
  or exists(select 1 from public.unified_tags where slug=p_label)
  or public.resolve_entity_tag(p_label) is not null
 then return null;end if;
 return jsonb_build_object('policy','country_import_marker:v1','entity_type',p_type,'entity_id',p_id,
  'country_id',c->>'id','country_code',c->>'code','raw_label',p_label,
  'record_hash',md5(e::text),'country_hash',md5(c::text));
end $fn$;
revoke all on function api_private.redundant_country_import_marker(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function api_private.redundant_country_import_marker(text,uuid,text,boolean) to service_role;

-- Suppress replay while the exact equality holds; reopen automatic retirements
-- if geography or the governed vocabulary changes. Manual decisions stay put.
do $producer$
declare d text;anchor text:='AND api_private.redundant_location_tag(p_type,p_id,p_label) IS NOT NULL';
 policy_anchor text:=$a$tag_suggestions.metadata#>>'{review_resolution,policy}'='reviewed_location_redirect:v1'$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
  or (length(d)-length(replace(d,policy_anchor,'')))/length(policy_anchor)<>3
 then raise exception 'Entity tag producer contract changed';end if;
 d:=replace(d,anchor,'AND (api_private.redundant_location_tag(p_type,p_id,p_label) IS NOT NULL OR
  (p_metadata->>''raw_label''=p_label AND api_private.redundant_country_import_marker(p_type,p_id,p_label) IS NOT NULL))');
 execute replace(d,policy_anchor,$a$tag_suggestions.metadata#>>'{review_resolution,policy}' in('reviewed_location_redirect:v1','country_import_marker:v1')$a$);
end $producer$;

create function api_private.reconcile_country_import_markers(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;proof jsonb;after_source jsonb;case_row record;after_case jsonb;n integer:=0;closed integer:=0;
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_country_import_markers'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in select s.*,to_jsonb(s) old_source from public.tag_suggestions s
  join public.venues v on s.entity_type='venue' and v.id=s.entity_id
  join public.countries c on c.id=v.country_id and s.suggested_tag_name=lower(c.code)||'-venue'
  where s.status='pending' and s.source='entity-tag-rules-v1' and s.tag_id is null
   and s.reviewed_by is null and s.reviewed_at is null and s.reason='Source evidence requires review'
   and s.metadata->>'origin'='imported-tag' and s.metadata->>'raw_label'=s.suggested_tag_name
   and not(coalesce(s.metadata,'{}') ?| array['review_resolution','manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
   and api_private.redundant_country_import_marker(s.entity_type,s.entity_id,s.suggested_tag_name) is not null
   and not exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions')
    and q.entity_id=s.id and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  order by s.created_at,s.id limit greatest(0,least(coalesce(p_batch,0),100)) for update of s skip locked
 loop
  proof:=api_private.redundant_country_import_marker(r.entity_type,r.entity_id,r.suggested_tag_name,true);
  if proof is null or exists(select 1 from public.review_queue q where q.entity_type in('tag_suggestion','tag_suggestions')
   and q.entity_id=r.id and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  then continue;end if;
  n:=n+1;
  if p_dry_run is distinct from false then continue;end if;
  update public.tag_suggestions s set status='rejected',reviewed_at=now(),
   reason='auto-resolution: country import marker duplicates existing venue country code',
   metadata=s.metadata||jsonb_build_object('review_resolution',proof||jsonb_build_object('at',now(),
    'human_reviewed',false,'scope','Redundant import proposal only; no geography or taxonomy fact verified or changed'))
   where s.id=r.id returning to_jsonb(s) into after_source;
  if after_source-array['status','reviewed_at','reason','metadata'] is distinct from
    r.old_source-array['status','reviewed_at','reason','metadata']
   or (after_source->'metadata')-'review_resolution' is distinct from r.old_source->'metadata'
   or api_private.redundant_country_import_marker(r.entity_type,r.entity_id,r.suggested_tag_name,true) is distinct from proof
  then raise exception 'Country import cleanup changed existing facts %',r.id;end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('tag_suggestion',r.id,'country_import_marker:v1',r.old_source,after_source);
  for case_row in select c.* from public.admin_review_cases c where c.active and c.family='record'
   and c.item->>'queue_type'='tags' and c.item->>'id'=r.id::text and jsonb_array_length(c.members)=1
   and c.members#>>'{0,queue_type}'='tags' and c.members#>>'{0,id}'=r.id::text
   for update of c skip locked
  loop
   if public.admin_review_item('tags',r.id) is not null then continue;end if;
   update public.admin_review_cases set active=false,updated_at=now() where id=case_row.id
    returning to_jsonb(admin_review_cases) into after_case;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',case_row.id,'country_import_marker_case:v1',to_jsonb(case_row),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run is distinct from false,'redundant_proposals',n,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_country_import_markers(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_country_import_markers(integer,boolean) to service_role;
do $hook$
declare d text;anchor text:=$a$jsonb_build_object('dry_run',p_dry_run,$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
 then raise exception 'Automatic review resolution return changed';end if;
 execute replace(d,anchor,'jsonb_build_object(''country_import_markers'',api_private.reconcile_country_import_markers(least(v_limit,50),p_dry_run)) || '||anchor);
end $hook$;

;

