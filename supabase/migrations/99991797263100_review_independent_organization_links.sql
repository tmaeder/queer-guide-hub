-- Owner policy: independent community/support/advocacy organizations do not
-- need an unrelated venue or commerce record. This verifies no ownership fact.
set local lock_timeout='5s';
create function api_private.organization_link_is_optional(p_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
declare o public.organizations;
begin
 select * into o from public.organizations where id=p_id;
 if not found or not coalesce(o.duplicate_of_id is null and o.linkage_disposition='pending'
  and o.primary_venue_id is null and cardinality(o.roles)>0
  and o.roles <@ array['community','support','advocacy']::text[],false)
 then return false;end if;
 if lower(coalesce(o.field_provenance#>>'{linkage_disposition,human_reviewed}','false'))='true'
  or lower(coalesce(o.field_provenance#>>'{linkage_disposition,source}','')) in('human','manual','user','admin')
  or exists(select 1 from public.content_revisions c where c.source_table='organizations' and c.source_id=o.id
   and c.actor_kind='human' and c.changed_fields && array['linkage_disposition','primary_venue_id'])
  or exists(select 1 from public.org_link_suggestions s where s.organization_id=o.id and coalesce(s.status,'pending') not in('approved','rejected'))
  or exists(select 1 from public.entity_quality_findings f where f.entity_type='organization' and f.entity_id=o.id
   and f.dimension='linkage' and (f.waived_at is not null or coalesce(f.evidence,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution']))
 then return false;end if;
 return not (
  exists(select 1 from public.venues v where v.organization_id=o.id and v.duplicate_of_id is null)
  or exists(select 1 from public.hotels h where h.organization_id=o.id and h.duplicate_of_id is null)
  or exists(select 1 from public.marketplace_merchants m where m.organization_id=o.id)
  or exists(select 1 from public.marketplace_brands b where b.organization_id=o.id)
  or exists(select 1 from public.affiliate_partners a where a.organization_id=o.id)
  or exists(select 1 from public.news_sources n where n.organization_id=o.id));
end $fn$;
revoke all on function api_private.organization_link_is_optional(uuid) from public,anon,authenticated;
grant execute on function api_private.organization_link_is_optional(uuid) to service_role;

do $producer$
declare d text;
 a text:=$a$'linkage',case when o.has_link or o.linkage_disposition in('standalone','not_applicable') then 'pass'
        when o.linkage_disposition='needs_review'$a$;
 b text:=$b$case when o.has_link then 'linked_entity_present' when o.linkage_disposition='standalone'$b$;
 c text:='select entity_type,entity_id,dimension,state,reason_code,evidence from rows';
begin
 d:=pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 or (length(d)-length(replace(d,b,'')))/length(b)<>1 or position(c in d)=0
 then raise exception 'Organization linkage producer changed';end if;
 d:=replace(d,a,$a$'linkage',case when o.has_link or o.linkage_disposition in('standalone','not_applicable') then 'pass'
        when api_private.organization_link_is_optional(o.id) then 'not_applicable'
        when o.linkage_disposition='needs_review'$a$);
 d:=replace(d,b,$b$case when o.has_link then 'linked_entity_present'
          when api_private.organization_link_is_optional(o.id) then 'role_has_no_link_requirement'
          when o.linkage_disposition='standalone'$b$);
 execute replace(d,c,c||$c$ quality_row where not exists(
   select 1 from public.entity_quality_findings held where quality_row.entity_type='organization'
    and quality_row.dimension='linkage' and held.entity_type=quality_row.entity_type
    and held.entity_id=quality_row.entity_id and held.dimension=quality_row.dimension
    and (held.waived_at is not null or coalesce(held.evidence,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution']))$c$);
end $producer$;

create function api_private.reconcile_optional_organization_links(p_batch integer default 50,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record; review_case record; after_org jsonb; after_finding jsonb; after_case jsonb; n integer:=0; closed integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_optional_organization_links'))
 then return jsonb_build_object('skipped','already_running');end if;
 for r in select f.id finding_id,o.id organization_id,to_jsonb(f) old_finding,to_jsonb(o) old_org
  from public.entity_quality_findings f join public.organizations o on o.id=f.entity_id
  where f.entity_type='organization' and f.dimension='linkage' and f.waived_at is null
   and ((f.state='pending' and f.reason_code='linkage_unresolved') or
    (f.state='not_applicable' and f.reason_code='role_has_no_link_requirement' and exists(
     select 1 from public.admin_review_cases c where c.active and c.family='business_link'
      and c.item->>'entity_id'=o.id::text and c.item->>'entity_table'='organizations')))
   and api_private.organization_link_is_optional(o.id)
  order by f.id limit greatest(0,least(coalesce(p_batch,0),200))
  for update of f skip locked for update of o skip locked
 loop
  -- Revalidate under both row locks, including newly added explicit proposals.
  if not api_private.organization_link_is_optional(r.organization_id) then continue;end if;
  n:=n+1;
  if p_dry_run is distinct from false then continue;end if;
  update public.entity_quality_findings f set state='not_applicable',reason_code='role_has_no_link_requirement',checked_at=now(),
   evidence=coalesce(f.evidence,'{}')||jsonb_build_object('link_policy',jsonb_build_object(
    'version','independent_organization:v1','roles',r.old_org->'roles','at',now(),'human_reviewed',false,
    'scope','Optional directory relationship only; ownership and other quality findings are unchanged'))
   where f.id=r.finding_id returning to_jsonb(f) into after_finding;
  update public.organizations o set quality_dimensions=coalesce(o.quality_dimensions,'{}')||jsonb_build_object('linkage',
   jsonb_build_object('state','not_applicable','reason_code','role_has_no_link_requirement','waived',false))
   where o.id=r.organization_id returning to_jsonb(o) into after_org;
  if after_org-array['quality_dimensions','updated_at'] is distinct from r.old_org-array['quality_dimensions','updated_at']
  then raise exception 'Linkage policy changed organization facts %',r.organization_id;end if;
  insert into public.business_brand_quality_events(entity_type,entity_id,dimension,previous_value,new_value,reason_code)
   values('organization',r.organization_id,'linkage',r.old_finding,after_finding,'role_has_no_link_requirement');
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('organization',r.organization_id,'organization_link_optional:v1',
    jsonb_build_object('organization',r.old_org,'finding',r.old_finding),jsonb_build_object('organization',after_org,'finding',after_finding));
  for review_case in select c.* from public.admin_review_cases c where c.active and c.family='business_link'
   and c.item->>'entity_table'='organizations' and c.item->>'entity_id'=r.organization_id::text
   and c.item->>'queue_type'='business-quality' and jsonb_array_length(c.members)=1
   for update of c skip locked
  loop
   if public.admin_review_item('business-quality',(review_case.item->>'id')::uuid) is not null then continue;end if;
   update public.admin_review_cases set active=false,updated_at=now() where id=review_case.id returning to_jsonb(admin_review_cases) into after_case;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_case',review_case.id,'optional_organization_case_reconciled:v1',to_jsonb(review_case),after_case);
   closed:=closed+1;
  end loop;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run is distinct from false,'optional_links',n,'cases_closed',closed);
end $fn$;
revoke all on function api_private.reconcile_optional_organization_links(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_optional_organization_links(integer,boolean) to service_role;
do $hook$
declare d text; a text:=$a$return jsonb_build_object('dry_run',p_dry_run,'logo_kept_current'$a$;
begin
 d:=pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Review autonomy return changed';end if;
 execute replace(d,a,$a$return jsonb_build_object('optional_organization_links',api_private.reconcile_optional_organization_links(least(v_limit,25),p_dry_run)) ||
 jsonb_build_object('dry_run',p_dry_run,'logo_kept_current'$a$);
end $hook$;
