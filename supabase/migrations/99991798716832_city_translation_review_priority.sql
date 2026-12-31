-- Draft: prioritize exact source-verified open city translation findings
-- within the existing bounded heavy sweep. Do not change the cadence or ACL.
set local lock_timeout='5s';
do $city_priority$
declare
  v_oid oid := to_regprocedure('api_private.reconcile_dead_review_groups(integer,boolean)');
  v_definition text;
  v_meta jsonb;
  v_anchor text;
  v_replacement text;
begin
  if v_oid is null then raise exception 'City translation reconciler missing'; end if;
  select pg_get_functiondef(v_oid), (to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults')
    ||jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid))
    into v_definition,v_meta from pg_proc p where p.oid=v_oid;
  v_anchor := $old0$   with cand as materialized (
    select c.id,c.description,c.description_i18n,c.field_provenance,
     encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex') h
    from public.cities c where c.duplicate_of_id is null and c.seo_indexable
     and c.description_i18n<>'{}'::jsonb
     and coalesce(c.field_provenance#>>'{description_i18n,checked_hash}','')
       <>encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')
    order by c.id limit v_limit),
$old0$;
  v_replacement := $new0$   with pending_inspect as materialized (
    -- Inspect at most the existing batch size of oldest exact public open warnings.
    select c.id,c.description,c.description_i18n,q.id case_id,q.created_at case_created_at
    from public.review_queue q join public.cities c on c.id=q.entity_id
    where q.entity_type='city' and q.review_type='CITY_TRANSLATION_STALE' and q.status='pending'
     and q.resolved_by is null and coalesce(q.details->>'restricted','false')='false'
     and c.duplicate_of_id is null and c.seo_indexable
     and c.description_i18n<>'{}'::jsonb
     and coalesce(c.field_provenance#>>'{description_i18n,checked_hash}','')
       <>encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')
     and c.shell_status='real' and coalesce(c.field_provenance#>>'{description_i18n,human_reviewed}','false') <> 'true'
     and not exists(select 1 from public.review_queue human_q
       where human_q.entity_type='city' and human_q.entity_id=c.id
        and human_q.review_type='CITY_TRANSLATION_STALE' and human_q.status='pending'
        and (human_q.resolved_by is not null or human_q.details->>'human_reviewed'='true'))
     and encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')
       not in (coalesce(c.field_provenance#>>'{description,source_hash}',''),
               coalesce(c.field_provenance#>>'{description_i18n,source_hash}',''))
    order by q.created_at,q.id,c.id limit v_limit),
   priority as materialized (
    -- Only complete, unambiguous current receipts can move ahead of the ordinary lane.
    select p.id,p.case_id,p.case_created_at,jsonb_object_agg(k.locale,jsonb_build_array(a.id,a.status,a.created_at)) priority_proof
    from pending_inspect p cross join lateral jsonb_each_text(p.description_i18n) k(locale,value)
    left join lateral (select s.id,s.status,s.created_at,
        s.current_value->>'value' src,s.proposed_value->>'value' val,
        count(*) over (partition by s.created_at) ties
       from public.ai_suggestions s
       where s.suggestion_type='translation' and s.entity_type='cities'
        and s.status in ('applied','approved') and s.proposed_value->>'field'='description'
        and s.entity_id=p.id and s.locale=k.locale
       order by s.created_at desc nulls last,s.id desc limit 1) a on true
    group by p.id,p.case_id,p.case_created_at,p.description
    having bool_and(coalesce(a.ties=1 and a.src=p.description and a.val=k.value,false))
    order by p.case_created_at,p.case_id,p.id
    limit greatest(0,v_limit-greatest(1,v_limit/4))),
   regular as materialized (
    -- Preserve the existing UUID selection for at least one quarter of the batch.
    select c.id from public.cities c where c.duplicate_of_id is null and c.seo_indexable
     and c.description_i18n<>'{}'::jsonb
     and coalesce(c.field_provenance#>>'{description_i18n,checked_hash}','')
       <>encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')
     and coalesce(c.field_provenance#>>'{description_i18n,human_reviewed}','false') <> 'true'
     and not exists(select 1 from public.review_queue human_q
       where human_q.entity_type='city' and human_q.entity_id=c.id
        and human_q.review_type='CITY_TRANSLATION_STALE' and human_q.status='pending'
        and (human_q.resolved_by is not null or human_q.details->>'human_reviewed'='true'))
     and not exists(select 1 from priority p where p.id=c.id)
    order by c.id limit greatest(0,v_limit-(select count(*)::integer from priority))),
   cand as materialized (
    select c.id,c.description,c.description_i18n,c.field_provenance,
     chosen.case_id priority_case_id,chosen.case_created_at priority_created_at,chosen.priority_proof,
     encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex') h
    from (
      select id,case_id,case_created_at,priority_proof from priority
      union all
      select id,null::uuid,null::timestamptz,null::jsonb from regular
    ) chosen join public.cities c on c.id=chosen.id),
$new0$;
  if (length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor)<>1 then
    raise exception 'City translation priority anchor 1 changed';
  end if;
  v_definition:=replace(v_definition,v_anchor,v_replacement);
  v_anchor := $old1$   select c.id,c.h,c.description_i18n,c.field_provenance,
$old1$;
  v_replacement := $new1$   select c.id,c.h,c.description_i18n,c.field_provenance,c.priority_case_id,c.priority_created_at,c.priority_proof,
$new1$;
  if (length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor)<>1 then
    raise exception 'City translation priority anchor 2 changed';
  end if;
  v_definition:=replace(v_definition,v_anchor,v_replacement);
  v_anchor := $old2$   group by c.id,c.h,c.description_i18n,c.field_provenance
  loop$old2$;
  v_replacement := $new2$   group by c.id,c.h,c.description_i18n,c.field_provenance,c.priority_case_id,c.priority_created_at,c.priority_proof
   order by c.priority_created_at nulls last,c.priority_case_id,c.id
  loop
   if r.priority_case_id is not null and (cardinality(r.stale)>0 or cardinality(r.unverified)>0) then continue; end if;$new2$;
  if (length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor)<>1 then
    raise exception 'City translation priority anchor 3 changed';
  end if;
  v_definition:=replace(v_definition,v_anchor,v_replacement);
  v_anchor := $old3$    and encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')=r.h
   returning$old3$;
  v_replacement := $new3$    and encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')=r.h
    and coalesce(c.field_provenance#>>'{description_i18n,human_reviewed}','false') <> 'true'
     and not exists(select 1 from public.review_queue human_q
       where human_q.entity_type='city' and human_q.entity_id=c.id
        and human_q.review_type='CITY_TRANSLATION_STALE' and human_q.status='pending'
        and (human_q.resolved_by is not null or human_q.details->>'human_reviewed'='true'))
    and (r.priority_case_id is null or (
      c.field_provenance is not distinct from r.field_provenance
      and c.duplicate_of_id is null and c.seo_indexable and c.shell_status='real'
      and exists(select 1 from public.review_queue q where q.id=r.priority_case_id
       and q.entity_type='city' and q.entity_id=c.id and q.review_type='CITY_TRANSLATION_STALE'
       and q.status='pending' and q.resolved_by is null and coalesce(q.details->>'restricted','false')='false')
      -- Recheck exact current receipt identity and values in the CAS statement.
      and r.priority_proof=(
       select case when bool_and(coalesce(a.ties=1 and a.src=c.description and a.val=k.value,false))
         then jsonb_object_agg(k.locale,jsonb_build_array(a.id,a.status,a.created_at)) end
       from jsonb_each_text(c.description_i18n) k(locale,value)
       left join lateral (select s.id,s.status,s.created_at,
        s.current_value->>'value' src,s.proposed_value->>'value' val,
        count(*) over (partition by s.created_at) ties
       from public.ai_suggestions s
       where s.suggestion_type='translation' and s.entity_type='cities'
        and s.status in ('applied','approved') and s.proposed_value->>'field'='description'
        and s.entity_id=c.id and s.locale=k.locale
       order by s.created_at desc nulls last,s.id desc limit 1) a on true)
    ))
   returning$new3$;
  if (length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor)<>1 then
    raise exception 'City translation priority anchor 4 changed';
  end if;
  v_definition:=replace(v_definition,v_anchor,v_replacement);
  execute v_definition;
  if v_meta is distinct from (select (to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults')
    ||jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid))
    from pg_proc p where p.oid=v_oid) then
    raise exception 'City translation reconciler contract changed';
  end if;
end $city_priority$;
