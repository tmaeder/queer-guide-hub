-- Five machine-owned review groups closed zero cases in 7 days (2026-12-01).
-- Measured on prod before writing this:
--
--   CITY_TRANSLATION_STALE (64): every one is a false positive. The detector
--     compared field_provenance.description.source_hash with the description hash;
--     the translator never writes that key, so any translated city read "stale"
--     forever. All 215 live translations on the 64 cities were made from the
--     current description (ai_suggestions current_value = description,
--     proposed_value = the live text).
--     Fix: the detector also accepts field_provenance.description_i18n.source_hash,
--     which this job stamps after checking each live locale against the applied
--     translation that wrote it. A locale made from older text is removed so the
--     translator refills it; a locale with no record is left for a person.
--   CITY_IMAGE_FLAGGED (24): 15 covers were already replaced by the refill job;
--     the daily city_quality_issue_sync (04:20) only closes them the next day.
--     Closed here as soon as the cover is clean; the other 9 wait for the refill.
--   business-quality (232): business_brand_quality_refresh auto-paused on
--     2026-11-17 (statement timeouts) and its cron is gone, so no finding was
--     rescored since. This runs the parts that close cases:
--     reconcile_superseded_business_findings (merged organizations) and the
--     linkage dimension for open linkage findings, with the detector's own rule.
--     Left for a person: organizations whose primary venue was merged away with no
--     merge-rule match, brands with no website or domain to link from, and
--     published brands with no products.
--   foursquare_independent_corroboration (35): all archived and unverified with no
--     other source. Closed only when the venue is merged, closed, or verified from
--     an independent source.
--   venue-kind (64): the name rule still matches every venue. Archiving a venue is
--     a decision, not a cleanup; nothing is closed here.
set local lock_timeout='5s';

do $view$
declare d text; a text:=$a$(COALESCE(((f.field_provenance -> 'description'::text) ->> 'source_hash'::text), ''::text) <> f.current_description_hash)$a$;
begin
 d:=pg_get_viewdef('public.city_quality_profile'::regclass);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'city translation detector changed'; end if;
 execute 'create or replace view public.city_quality_profile as '||replace(d,a,
  a||$b$ AND (COALESCE(((f.field_provenance -> 'description_i18n'::text) ->> 'source_hash'::text), ''::text) <> f.current_description_hash)$b$);
end $view$;

create function api_private.reconcile_dead_review_groups(p_batch integer default 100,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record; v_after jsonb; v_dry boolean:=p_dry_run is distinct from false;
 v_limit integer:=greatest(0,least(coalesce(p_batch,100),500));
 v_tr_verified integer:=0; v_tr_dropped integer:=0; v_tr_unverifiable integer:=0; v_city_closed integer:=0;
 v_links integer:=0; v_fsq integer:=0; v_superseded jsonb:='{}';
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;

 -- 1. City translations: check each live locale against the translation that wrote it.
 -- The ai_suggestions scan only runs while an unchecked translated city exists.
 if exists(select 1 from public.cities c where c.duplicate_of_id is null and c.seo_indexable
   and c.description_i18n<>'{}'::jsonb
   and coalesce(c.field_provenance#>>'{description_i18n,checked_hash}','')
     <>encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')) then
  for r in
   with cand as materialized (
    select c.id,c.description,c.description_i18n,c.field_provenance,
     encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex') h
    from public.cities c where c.duplicate_of_id is null and c.seo_indexable
     and c.description_i18n<>'{}'::jsonb
     and coalesce(c.field_provenance#>>'{description_i18n,checked_hash}','')
       <>encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')
    order by c.id limit v_limit),
   applied as materialized (
    select distinct on (s.entity_id,s.locale) s.entity_id,s.locale,
     s.current_value->>'value' src,s.proposed_value->>'value' val
    from public.ai_suggestions s
    where s.suggestion_type='translation' and s.entity_type='cities' and s.status in ('applied','approved')
     and s.proposed_value->>'field'='description' and s.entity_id in (select id from cand)
    order by s.entity_id,s.locale,s.created_at desc)
   select c.id,c.h,c.description_i18n,c.field_provenance,
    coalesce(array_agg(k.loc) filter (where a.src is not null and a.src<>c.description),'{}') stale,
    coalesce(array_agg(k.loc) filter (where a.src is null or (a.src=c.description and a.val is distinct from c.description_i18n->>k.loc)),'{}') unverified,
    coalesce(array_agg(k.loc) filter (where a.src=c.description and a.val=c.description_i18n->>k.loc),'{}') fresh
   from cand c cross join lateral jsonb_object_keys(c.description_i18n) k(loc)
   left join applied a on a.entity_id=c.id and a.locale=k.loc
   group by c.id,c.h,c.description_i18n,c.field_provenance
  loop
   v_tr_dropped:=v_tr_dropped+cardinality(r.stale);
   if cardinality(r.unverified)>0 then v_tr_unverifiable:=v_tr_unverifiable+1; else v_tr_verified:=v_tr_verified+1; end if;
   if v_dry then continue; end if;
   v_after:=null;
   update public.cities c set description_i18n=c.description_i18n-r.stale,
    field_provenance=coalesce(c.field_provenance,'{}'::jsonb)||jsonb_build_object('description_i18n',
     jsonb_build_object('checked_hash',r.h,'checked_at',now(),'locales',to_jsonb(r.fresh),
      'stale_removed',to_jsonb(r.stale),'unverified',to_jsonb(r.unverified),'human_reviewed',false,
      'method','applied translation made from the current description')
     ||case when cardinality(r.unverified)=0 then jsonb_build_object('source_hash',r.h) else '{}'::jsonb end),
    updated_at=now()
   where c.id=r.id and c.description_i18n=r.description_i18n
    and encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')=r.h
   returning jsonb_build_object('description_i18n',c.description_i18n,'field_provenance',c.field_provenance->'description_i18n') into v_after;
   if v_after is null then continue; end if;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('city',r.id,case when cardinality(r.stale)>0 then 'city_translation_stale_locales_removed' else 'city_translation_verified_current' end,
     jsonb_build_object('description_i18n',r.description_i18n,'field_provenance',r.field_provenance->'description_i18n'),v_after);
  end loop;
 end if;

 -- 2. City findings whose signal is gone: close now instead of at the next 04:20 sync.
 -- Same rule as city_quality_profile for these two codes.
 for r in
  select q.* from public.review_queue q left join public.cities c on c.id=q.entity_id
  where q.entity_type='city' and q.status='pending' and q.resolved_by is null
   and q.review_type in ('CITY_TRANSLATION_STALE','CITY_IMAGE_FLAGGED')
   and (c.id is null or c.duplicate_of_id is not null or not c.seo_indexable
    or (q.review_type='CITY_TRANSLATION_STALE' and (c.description_i18n='{}'::jsonb
     or encode(extensions.digest(coalesce(c.description,''),'sha256'),'hex')
       in (coalesce(c.field_provenance#>>'{description,source_hash}',''),coalesce(c.field_provenance#>>'{description_i18n,source_hash}',''))))
    or (q.review_type='CITY_IMAGE_FLAGGED' and (nullif(btrim(c.curated_image_url),'') is not null
     or (not coalesce(c.image_flagged,false) and not exists(select 1 from public.image_asset_links l
      join public.image_assets ia on ia.id=l.asset_id
      where l.entity_type='city' and l.entity_id=c.id and l.role='cover'
       and (ia.is_flagged or ia.status in ('flagged','deleted')))))))
  order by q.created_at,q.id limit v_limit for update of q skip locked
 loop
  v_city_closed:=v_city_closed+1;
  if v_dry then continue; end if;
  update public.review_queue set status='resolved',resolved_at=now(),
   details=coalesce(details,'{}'::jsonb)||jsonb_build_object('resolution','quality_signal_cleared',
    'resolved_automatically',true,'human_reviewed',false)
   where id=r.id returning to_jsonb(review_queue) into v_after;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('review_queue',r.id,'city_quality_signal_cleared',to_jsonb(r),v_after);
 end loop;

 -- 3. Business findings: the parts of the paused refresh that close cases.
 if pg_try_advisory_xact_lock(hashtext('business_quality_lifecycle')) then
  v_superseded:=public.reconcile_superseded_business_findings(v_limit,v_dry);
  for r in
   select f.* from public.entity_quality_findings f
   left join public.organizations o on f.entity_type='organization' and o.id=f.entity_id
   left join public.marketplace_brands b on f.entity_type='marketplace_brand' and b.id=f.entity_id
   where f.dimension='linkage' and f.state in ('fail','pending') and f.waived_at is null
    and f.reason_code in ('linkage_unresolved','organization_link_pending')
    and ((f.entity_type='marketplace_brand' and b.organization_id is not null)
     or (f.entity_type='organization' and o.duplicate_of_id is null and (
      exists(select 1 from public.venues v where v.organization_id=o.id and v.duplicate_of_id is null)
      or exists(select 1 from public.hotels h where h.organization_id=o.id and h.duplicate_of_id is null)
      or exists(select 1 from public.marketplace_merchants m where m.organization_id=o.id)
      or exists(select 1 from public.marketplace_brands mb where mb.organization_id=o.id)
      or exists(select 1 from public.affiliate_partners ap where ap.organization_id=o.id)
      or exists(select 1 from public.news_sources ns where ns.organization_id=o.id))))
   order by f.id limit v_limit for update of f skip locked
  loop
   v_links:=v_links+1;
   if v_dry then continue; end if;
   update public.entity_quality_findings f set state='pass',checked_at=now(),
    reason_code=case when r.entity_type='organization' then 'linked_entity_present' else 'organization_linked' end,
    evidence=coalesce(f.evidence,'{}'::jsonb)||jsonb_build_object('rescored',jsonb_build_object('at',now(),'human_reviewed',false))
   where f.id=r.id returning to_jsonb(f) into v_after;
   insert into public.business_brand_quality_events(entity_type,entity_id,dimension,previous_value,new_value,reason_code)
    values(r.entity_type,r.entity_id,'linkage',to_jsonb(r),v_after,'linkage_rescored');
   if r.entity_type='organization' then
    update public.organizations set quality_dimensions=coalesce(quality_dimensions,'{}'::jsonb)||jsonb_build_object('linkage',
     jsonb_build_object('state','pass','reason_code',v_after->>'reason_code','waived',false)) where id=r.entity_id;
   else
    update public.marketplace_brands set quality_dimensions=coalesce(quality_dimensions,'{}'::jsonb)||jsonb_build_object('linkage',
     jsonb_build_object('state','pass','reason_code',v_after->>'reason_code','waived',false)) where id=r.entity_id;
   end if;
  end loop;
 else
  v_superseded:=jsonb_build_object('skipped','already_running');
 end if;

 -- 4. Foursquare corroboration requests that are moot or answered.
 for r in
  select q.* from public.review_queue q left join public.venues v on v.id=q.entity_id
  where q.entity_type='venue' and q.status='pending' and q.resolved_by is null
   and q.review_type='foursquare_independent_corroboration'
   and (v.id is null or v.duplicate_of_id is not null or v.closed_at is not null
    or (v.verified is true and v.verified_by is not null and nullif(btrim(v.verification_source),'') is not null
     and lower(v.verification_source) not in ('foursquare','foursquare_os')
     and coalesce(v.verification_evidence,'{}'::jsonb)<>'{}'::jsonb))
  order by q.created_at,q.id limit v_limit for update of q skip locked
 loop
  v_fsq:=v_fsq+1;
  if v_dry then continue; end if;
  update public.review_queue set status='resolved',resolved_at=now(),
   details=coalesce(details,'{}'::jsonb)||jsonb_build_object('resolution','venue_merged_closed_or_independently_verified',
    'resolved_automatically',true,'human_reviewed',false)
   where id=r.id returning to_jsonb(review_queue) into v_after;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('review_queue',r.id,'foursquare_corroboration_moot',to_jsonb(r),v_after);
 end loop;

 return jsonb_build_object('dry_run',v_dry,'city_translations_verified',v_tr_verified,
  'city_translation_locales_removed',v_tr_dropped,'city_translations_unverifiable',v_tr_unverifiable,
  'city_findings_closed',v_city_closed,'business_superseded',v_superseded,'business_links_rescored',v_links,
  'foursquare_requests_closed',v_fsq);
end $fn$;
revoke all on function api_private.reconcile_dead_review_groups(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_dead_review_groups(integer,boolean) to service_role;

do $hook$
declare definition text;anchor text:=$anchor$jsonb_build_object('dry_run',p_dry_run,$anchor$;
begin
 definition:=pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'Automatic resolution return contract changed';end if;
 execute replace(definition,anchor,'jsonb_build_object(''dead_review_groups'',api_private.reconcile_dead_review_groups(v_limit,p_dry_run)) || '||anchor);
end $hook$;

do $verify$
begin
 if position($a$(f.field_provenance -> 'description_i18n'::text) ->> 'source_hash'::text$a$ in pg_get_viewdef('public.city_quality_profile'::regclass))=0
 then raise exception 'translation detector does not read the translation stamp';end if;
 if position('reconcile_dead_review_groups' in regexp_replace(pg_get_functiondef('api_private.run_review_automatic_resolution(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g'))=0
 then raise exception 'dead review groups not wired into automatic resolution';end if;
 if has_function_privilege('anon','api_private.reconcile_dead_review_groups(integer,boolean)','execute')
  or has_function_privilege('authenticated','api_private.reconcile_dead_review_groups(integer,boolean)','execute')
 then raise exception 'dead review groups reconciler is exposed';end if;
end $verify$;
