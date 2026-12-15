-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215164634 with no repo file — the signature of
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
-- Independent brands need no parent organization. Preserve explicit proposals
-- and editorial holds; this policy verifies no ownership or identity claim.
set local lock_timeout='5s';

create function api_private.brand_link_is_optional(p_id uuid)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists(select 1 from public.marketplace_brands b where b.id=p_id and b.organization_id is null
  and coalesce(jsonb_typeof(b.profile_resolution),'null') in('null','object')
  and coalesce(b.profile_resolution->>'organization','') in('','source_unavailable')
  and not(coalesce(b.profile_resolution,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
  and coalesce(b.reviewer_note,'') !~* '(manual[_ ]hold|manual[_ ]review[_ ]required|do not (apply|link)|force_review)'
  and not exists(select 1 from public.org_link_suggestions s
   where s.entity_type in('brand','marketplace_brand','marketplace_brands') and s.entity_id=b.id
    and coalesce(s.status,'pending')<>'rejected')
  and not exists(select 1 from public.content_revisions h where h.source_table='marketplace_brands' and h.source_id=b.id
   and h.actor_kind='human' and h.changed_fields&&array['organization_id'])
  and not exists(select 1 from public.entity_quality_findings f where f.entity_type='marketplace_brand' and f.entity_id=b.id
   and f.dimension='linkage' and (f.waived_at is not null or coalesce(f.evidence,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']))
  and not exists(select 1 from public.review_queue q where q.entity_type in('brand','marketplace_brand','marketplace_brands')
   and q.entity_id=b.id and q.status='pending' and (q.resolved_by is not null or coalesce(q.details,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])));
$fn$;
revoke all on function api_private.brand_link_is_optional(uuid) from public,anon,authenticated;
grant execute on function api_private.brand_link_is_optional(uuid) to service_role;

do $producer$
declare d text;
 state_anchor text:=$a$('linkage',case when b.organization_id is not null then 'pass' when b.profile_resolution->>'organization'='source_unavailable'$a$;
 reason_anchor text:=$a$case when b.organization_id is not null then 'organization_linked' when b.profile_resolution->>'organization'='source_unavailable'$a$;
 hold_anchor text:=$a$quality_row.entity_type='organization'$a$;
 hold_flags text:=$a$array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution']$a$;
begin
 d:=regexp_replace(pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,state_anchor,'')))/length(state_anchor)<>1
  or (length(d)-length(replace(d,reason_anchor,'')))/length(reason_anchor)<>1
  or (length(d)-length(replace(d,hold_anchor,'')))/length(hold_anchor)<>2
  or (length(d)-length(replace(d,hold_flags,'')))/length(hold_flags)<>2
 then raise exception 'Brand linkage producer changed';end if;
 d:=replace(d,state_anchor,$a$('linkage',case when b.organization_id is not null then 'pass'
        when api_private.brand_link_is_optional(b.id) then 'not_applicable' when b.profile_resolution->>'organization'='source_unavailable'$a$);
 d:=replace(d,reason_anchor,$a$case when b.organization_id is not null then 'organization_linked'
        when api_private.brand_link_is_optional(b.id) then 'brand_has_no_link_requirement' when b.profile_resolution->>'organization'='source_unavailable'$a$);
 d:=replace(d,hold_anchor,$a$quality_row.entity_type in('organization','marketplace_brand')$a$);
 execute replace(d,hold_flags,$a$array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']$a$);
end $producer$;

create function api_private.reconcile_optional_brand_links(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;c record;after_brand jsonb;after_finding jsonb;after_case jsonb;n integer:=0;closed integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_batch is null or p_batch not between 0 and 200 or p_dry_run is null then raise exception 'Invalid brand batch';end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_optional_brand_links'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in select f.id finding_id,b.id brand_id,to_jsonb(f) old_finding,to_jsonb(b) old_brand
  from public.entity_quality_findings f join public.marketplace_brands b on b.id=f.entity_id
  where f.entity_type='marketplace_brand' and f.dimension='linkage' and f.waived_at is null
   and ((f.state='pending' and f.reason_code='organization_link_pending') or
    (f.state='not_applicable' and f.reason_code='brand_has_no_link_requirement' and exists(
     select 1 from public.admin_review_cases active_case where active_case.active and active_case.family='business_link'
      and active_case.item->>'entity_table'='marketplace_brands' and active_case.item->>'entity_id'=b.id::text
      and active_case.item->>'queue_type'='business-quality' and jsonb_array_length(active_case.members)=1
      and active_case.members->0->>'id'=active_case.item->>'id' and active_case.members->0->>'queue_type'='business-quality'
      and public.admin_review_item('business-quality',(active_case.item->>'id')::uuid) is null)))
   and api_private.brand_link_is_optional(b.id)
  order by f.id limit p_batch for update of f,b skip locked
 loop
  if not api_private.brand_link_is_optional(r.brand_id) then continue;end if;
  n:=n+1;
  if p_dry_run then continue;end if;
  update public.entity_quality_findings f set state='not_applicable',reason_code='brand_has_no_link_requirement',checked_at=now(),
   evidence=coalesce(f.evidence,'{}')||jsonb_build_object('link_policy',jsonb_build_object('version','independent_brand:v1',
    'at',now(),'human_reviewed',false,'scope','Optional directory link only; ownership and other quality findings unchanged'))
   where f.id=r.finding_id returning to_jsonb(f) into after_finding;
  update public.marketplace_brands b set quality_dimensions=coalesce(b.quality_dimensions,'{}')||jsonb_build_object('linkage',
   jsonb_build_object('state','not_applicable','reason_code','brand_has_no_link_requirement','waived',false))
   where b.id=r.brand_id returning to_jsonb(b) into after_brand;
  if after_brand-array['quality_dimensions','updated_at'] is distinct from r.old_brand-array['quality_dimensions','updated_at']
  then raise exception 'Optional link policy changed brand facts';end if;
  insert into public.business_brand_quality_events(entity_type,entity_id,dimension,previous_value,new_value,reason_code)
   values('marketplace_brand',r.brand_id,'linkage',r.old_finding,after_finding,'brand_has_no_link_requirement');
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('marketplace_brand',r.brand_id,'brand_link_optional:v1',jsonb_build_object('brand',r.old_brand,'finding',r.old_finding),
    jsonb_build_object('brand',after_brand,'finding',after_finding));
  for c in select review_case.* from public.admin_review_cases review_case
   where review_case.active and review_case.family='business_link' and review_case.item->>'entity_table'='marketplace_brands'
    and review_case.item->>'entity_id'=r.brand_id::text and review_case.item->>'queue_type'='business-quality'
    and jsonb_array_length(review_case.members)=1 and review_case.members->0->>'id'=review_case.item->>'id'
    and review_case.members->0->>'queue_type'='business-quality' for update of review_case skip locked
  loop
   if public.admin_review_item('business-quality',(c.item->>'id')::uuid) is not null then continue;end if;
   update public.admin_review_cases set active=false,updated_at=now() where id=c.id returning to_jsonb(admin_review_cases) into after_case;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',c.id,'optional_brand_case_reconciled:v1',to_jsonb(c),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'optional_links',n,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_optional_brand_links(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_optional_brand_links(integer,boolean) to service_role;

do $maintenance$
declare d text;anchor text:=$a$return jsonb_build_object('optional_organization_links',$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then raise exception 'Review autonomy hook changed';end if;
 execute replace(d,anchor,$a$return jsonb_build_object('optional_brand_links',api_private.reconcile_optional_brand_links(least(v_limit,25),p_dry_run)) ||
  jsonb_build_object('optional_organization_links',$a$);
end $maintenance$;
;
