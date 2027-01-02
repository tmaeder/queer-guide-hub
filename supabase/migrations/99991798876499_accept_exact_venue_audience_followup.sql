-- Explicit owner-authorized interpretation of the one native historical
-- tag-audience proposal cohort. No background execution or generator change.
-- The authenticated admin must preview, then submit exactly its eligible digest
-- and count. Existing public labels are interpreted as audience facets; this is
-- not an independent evidence receipt or an access-restriction decision.
create or replace function public.accept_exact_venue_audience_20270101(
  p_apply boolean default false,
  p_expected_eligible integer default null,
  p_expected_digest text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set timezone = 'UTC'
as $f$
declare
  expected_n constant integer := 1956;
  expected_ids constant text := '451e776404dfa5d5015022333bee5552';
  expected_content constant text := '0491e9e5350784b8b104ca24d64c5e5e';
  cohort_timestamp constant timestamptz := '2027-01-01 21:18:46.23792+00';
  audit_source constant text := 'owner-approved-existing-tags:20270101';
  review_note constant text := 'Owner approved interpretation of existing venue tags as audience facets; public versus internal directory-held scope preserved; no independent source verification claimed.';
  allowed_ids constant uuid[] := array['0d690115-160c-4b0d-9335-f92cccaf84e3'::uuid,'130552a9-1b24-4d95-958b-c1cf8cc14931'::uuid,'258dd916-70e1-4975-a2c3-8c1cdcd3a8b3'::uuid,'39a4ffe3-502d-4b5a-a705-6dc172aaa3de'::uuid,'5441cd82-4440-47ea-9714-21006f5d625c'::uuid,'66cec6f8-8b41-4cd3-98a7-db9e027856f0'::uuid,'7e07a894-ecb7-4ca9-a3a8-ce7686a9c2dc'::uuid,'b56501c3-5276-45bf-a92e-39e57c44b766'::uuid,'360a107e-8aa1-40de-9a20-4e9d2c6a435e'::uuid,'50acb2a3-b1a7-43b0-8303-1d1ff8942d48'::uuid,'7d0a3141-5382-458d-8441-bae40c855115'::uuid,'aa5c5f91-c4b1-46ab-9c29-c5bb53d5b7bc'::uuid];
  allowed_public_ids constant uuid[] := array['0d690115-160c-4b0d-9335-f92cccaf84e3'::uuid,'130552a9-1b24-4d95-958b-c1cf8cc14931'::uuid,'258dd916-70e1-4975-a2c3-8c1cdcd3a8b3'::uuid,'39a4ffe3-502d-4b5a-a705-6dc172aaa3de'::uuid,'5441cd82-4440-47ea-9714-21006f5d625c'::uuid,'66cec6f8-8b41-4cd3-98a7-db9e027856f0'::uuid,'7e07a894-ecb7-4ca9-a3a8-ce7686a9c2dc'::uuid,'b56501c3-5276-45bf-a92e-39e57c44b766'::uuid];
  actor uuid := auth.uid();
  n integer; distinct_entities integer; open_n integer; open_total integer; invalid_n integer;
  id_digest text; content_digest text;
  eligible_n integer; public_n integer; internal_n integer; eligible_digest text; fully_reviewed_n integer;
  audit_n integer; changed_n integer; approved_n integer; audit_inserted integer;
  eligible_ids uuid[]; internal_ids uuid[]; scope_by_id jsonb; effect_plan jsonb; dependency_digest text; other_quality_digest text; other_search_q_digest text; other_review_digest text; search_stats_digest text; mismatch_n integer;
begin
  if actor is null or public.has_any_role_jwt(array['admin'::public.app_role]) is not true then
    raise exception 'admin authorization required' using errcode='42501';
  end if;
  if p_apply is null then raise exception 'explicit mode required' using errcode='22023'; end if;
  if p_apply then
    -- The exact cohort and audit membership must not change during execution.
    -- NOWAIT avoids stalling live import/review writers.
    lock table public.entity_review_queue in share row exclusive mode nowait;
    lock table public.venue_consensus_audit in share row exclusive mode nowait;
    lock table api_private.directory_decisions in share mode nowait;
    lock table public.venue_quality_rollout, public.venue_quality_snapshots in share mode nowait;
    lock table public.geo_country_profiles in share mode nowait;
    -- Directory-held records with any existing search document remain excluded.
    -- Prevent a concurrent reindex from creating a document before the post-check.
    lock table public.search_documents in share mode nowait;
    lock table public.target_groups,public.review_field_registry in share mode nowait;
    lock table public.unified_tags,public.entity_tag_rules,public.entity_tag_field_map,
      public.tag_aliases,public.kink_filter_terms,public.venue_sources in share mode nowait;
    lock table public.unified_tag_assignments,public.venue_tag_assignments,public.tag_suggestions,
      public.venue_quality_recompute_queue,public.search_reindex_queue,public.search_reindex_drain_stats in share row exclusive mode nowait;
    -- Only the two policy rows consulted by queue_entity_tag are pinned.
    -- No lock of unrelated scheduler telemetry or jobs.
    perform a.id from public.admin_automations a
      where a.slug in ('review_automatic_resolution','review_tag_proposal_groups')
      order by a.slug for share of a nowait;
    -- Row-lock the reviewed venue set, never inspect or export protected details.
    perform v.id from public.venues v join public.entity_review_queue q on q.entity_id=v.id
      where q.entity_type='venue' and q.field='target_groups' and q.model='tag-audience-map'
        and q.created_at=cohort_timestamp and q.id=any(allowed_ids)
      order by v.id for update of v nowait;
  end if;

  if not exists(select 1 from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attname='slug'
       where i.indrelid='public.admin_automations'::regclass and i.indisunique and i.indisvalid
         and i.indisready and i.indimmediate and i.indpred is null and i.indexprs is null
         and i.indnkeyatts=1 and i.indkey[0]=a.attnum)
     or (select count(*) from public.admin_automations a
         where a.slug in ('review_automatic_resolution','review_tag_proposal_groups') and a.enabled is true)<>2
     then raise exception 'audience taxonomy automation policy drift' using errcode='22023'; end if;
  if md5(pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure)) is distinct from '538cf77f2176346ae9a99a1b6761f535'
    or md5(pg_get_functiondef('api_private.entity_tags_before_write()'::regprocedure)) is distinct from '233cab43b8e38ec66143560e3b91d944'
    or md5(pg_get_functiondef('api_private.entity_tags_after_write()'::regprocedure)) is distinct from '62d0b0591a90e3603948014e6ebca950'
    or md5(pg_get_functiondef('public.entity_tag_candidates(text,text,text,text)'::regprocedure)) is distinct from '73aa7cc56217bf6f3d21fe7dfe90c9eb'
    or md5(pg_get_functiondef('public.resolve_entity_tag(text)'::regprocedure)) is distinct from '4d473d3b425ab8cf811f6ea09c57a2ea'
    or md5(pg_get_functiondef('public.listing_source_kind(text)'::regprocedure)) is distinct from '82f866fe00dc6a25bf38831f7defe614'
    or not exists(select 1 from pg_trigger where tgrelid='public.venues'::regclass and tgfoid='api_private.entity_tags_before_write()'::regprocedure and tgenabled='O')
    or not exists(select 1 from pg_trigger where tgrelid='public.venues'::regclass and tgfoid='api_private.entity_tags_after_write()'::regprocedure and tgenabled='O')
    or md5(pg_get_functiondef('public.kink_amenity_to_tags()'::regprocedure)) is distinct from '716070dfa780900ffd70ccb9dba9d946'
    or md5(pg_get_functiondef('public.sync_venue_tag_assignment_graph()'::regprocedure)) is distinct from '053cdc6fd469898af4e472be63c8f881'
    or md5(pg_get_functiondef('public.enqueue_venue_quality_from_tag_assignment()'::regprocedure)) is distinct from 'bc5f3e6b1548bf0f21ab037fdee7d55e'
    or md5(pg_get_functiondef('public.enqueue_venue_quality_from_venue()'::regprocedure)) is distinct from '38567f2da1812f10b7c6fb073dcf5619'
    or md5(pg_get_functiondef('api_private.entity_tag_assignment_guard()'::regprocedure)) is distinct from '77fceb5e4b000591f893b5b54d47372a'
    or md5(pg_get_functiondef('public.search_documents_sync()'::regprocedure)) is distinct from '9aff72d2bb7fc4b3ffacb72a7ff7e323'
    or coalesce(current_setting('app.entity_tag_sync',true),'')='on'
    or coalesce(current_setting('app.entity_tag_reject',true),'')<>''
    or coalesce(current_setting('app.entity_tag_mode',true),'')='legacy'
    or public.has_role_jwt('admin'::public.app_role) is not true
  then raise exception 'audience taxonomy contract drift' using errcode='22023'; end if;

  -- The original proposal identity and immutable content must be exact.
  select count(*),count(distinct entity_id),
    count(*) filter(where status='open' and reviewer_id is null and reviewed_at is null and reviewer_note is null),
    count(*) filter(where status='open'),
    count(*) filter(where confidence is distinct from 0.60 or not coalesce(case
      when jsonb_typeof(citations)='array' then jsonb_array_length(citations)>0 and not exists(
       select 1 from jsonb_array_elements(citations) c where case when jsonb_typeof(c)='object' then
        c->>'source' is distinct from 'venue tags'
        or array(select jsonb_object_keys(c) order by 1)<>array['source','tag','target_group']
       else true end)
      else false end,false)),
    md5(string_agg(id::text,E'\n' order by id)),
    md5(string_agg(md5(concat_ws(E'\n',id,entity_type,entity_id,field,
      proposed_value::text,citations::text,confidence,model,created_at::text)),E'\n' order by id))
  into n,distinct_entities,open_n,open_total,invalid_n,id_digest,content_digest
  from public.entity_review_queue where entity_type='venue' and field='target_groups'
    and model='tag-audience-map' and created_at=cohort_timestamp;
  if n<>expected_n or distinct_entities<>expected_n or invalid_n<>0
     or id_digest is distinct from expected_ids or content_digest is distinct from expected_content then
    raise exception 'exact audience cohort drift' using errcode='22023';
  end if;

  if (select count(*) from public.review_field_registry r where r.entity_type='venue' and r.field='target_groups'
       and r.active is true and r.batchable is false and r.risk_gate is null and r.target_table='venues'
       and r.target_column='target_groups' and r.value_key='value' and r.apply_mode='text_array_union'
       and r.apply_args='{}'::jsonb)<>1 then
    raise exception 'audience review registry drift' using errcode='22023';
  end if;

  -- Do not permit a second application. In particular, an excluded record becoming
  -- public later cannot inherit this historical approval and be applied silently.
  select count(*) into audit_n from public.venue_consensus_audit where winning_source=audit_source;
  if audit_n<>0 then
    raise exception 'owner interpretation already applied; independent audit required for further work'
      using errcode='22023';
  end if;
  if open_n<>open_total then raise exception 'audience proposal status drift' using errcode='22023'; end if;

  -- Bind table-wide taxonomy policy and only selected venue/country dependencies.
  -- No underlying payload leaves this SECURITY DEFINER function.
  select md5(concat_ws(E'\n',
    (select md5(coalesce(string_agg(md5((to_jsonb(t)-array['usage_count','updated_at','quality_score','quality_breakdown','last_quality_at'])::text),E'\n' order by t.id),'')) from public.unified_tags t),
    (select md5(coalesce(string_agg(md5(to_jsonb(t)::text),E'\n' order by md5(to_jsonb(t)::text)),'')) from public.tag_aliases t),
    (select md5(coalesce(string_agg(md5(to_jsonb(t)::text),E'\n' order by md5(to_jsonb(t)::text)),'')) from public.entity_tag_rules t),
    (select md5(coalesce(string_agg(md5(to_jsonb(t)::text),E'\n' order by md5(to_jsonb(t)::text)),'')) from public.entity_tag_field_map t),
    (select md5(coalesce(string_agg(md5(to_jsonb(t)::text),E'\n' order by md5(to_jsonb(t)::text)),'')) from public.kink_filter_terms t),
    (select md5(string_agg(md5(jsonb_build_object('id',t.id,'slug',t.slug,'enabled',t.enabled)::text),E'\n' order by t.slug)) from public.admin_automations t where t.slug in ('review_automatic_resolution','review_tag_proposal_groups')),
    (select md5(coalesce(string_agg(md5(to_jsonb(t)::text),E'\n' order by md5(to_jsonb(t)::text)),'')) from public.venue_sources t
      where exists(select 1 from public.entity_review_queue q where q.id=any(allowed_ids) and q.entity_id=t.venue_id)),
    (select md5(coalesce(string_agg(md5(to_jsonb(t)::text),E'\n' order by md5(to_jsonb(t)::text)),'')) from public.geo_country_profiles t
      where exists(select 1 from public.entity_review_queue q join public.venues v on v.id=q.entity_id where q.id=any(allowed_ids) and v.country_id=t.place_id)),
    (select md5(coalesce(string_agg(md5(to_jsonb(t)::text),E'\n' order by md5(to_jsonb(t)::text)),'')) from public.target_groups t)
  )) into dependency_digest;
  with m(tag,tg) as (values
    ('gay-bar','gay'),('gay-club','gay'),('gay-sauna','gay'),('gay','gay'),('gay-men','gay'),
    ('men-only','men'),('leather','leather-kink'),('leather-bar','leather-kink'),('fetish','leather-kink'),('kink','leather-kink'),
    ('bear-bar','bears'),('sex-positive','sex-positive'),('family-friendly','families'),
    ('lgbtq','lgbtq'),('queer','lgbtq'),('queer-community','lgbtq'),('queer-space','lgbtq'),
    ('lgbtq-bar','lgbtq'),('lgbtq-club','lgbtq'),('lgbtq-venue','lgbtq')
  ), eligible as (
    select q.id, v.id venue_id, v.updated_at, v.tags, q.proposed_value,
      api_private.directory_visible('venue',v.id) directory_public,
      jsonb_build_object('verdict',dd.verdict,'locked',dd.locked,'revision',dd.revision) directory_snapshot,
      not exists(select from jsonb_array_elements(q.citations) c
        where not exists(select from public.unified_tags t join public.unified_tag_assignments a on a.tag_id=t.id
          where t.slug=c->>'tag' and t.status='active' and a.entity_id=v.id
            and a.entity_type in ('venue','venues') and a.reviewed_at is not null)) fully_reviewed
    from public.entity_review_queue q
    join public.venues v on v.id=q.entity_id
    join public.venue_catalog_public cat on cat.id=v.id
    left join api_private.directory_decisions dd on dd.kind='venue' and dd.entity_id=v.id
    where q.entity_type='venue' and q.field='target_groups' and q.model='tag-audience-map'
      and q.created_at=cohort_timestamp and q.status='open' and q.id=any(allowed_ids)
      and api_private.directory_visible('venue',v.id) is not distinct from (q.id=any(allowed_public_ids))
      -- Exact independently verified closure or adult/access restriction evidence
      -- conflicts with legacy audience tags. Keep these proposals open and all
      -- venue fields unchanged for separate source-backed review.
      and q.id not in (
        '44472025-b1ae-4538-a6d5-e53bc00b7d1b'::uuid, -- confirmed closure
        '0508cf05-2e97-4ba9-972b-5a914740c876'::uuid, -- advertised restricted CODE bar
        'ad9693a3-df67-4a05-a507-2c6c8669526a'::uuid, -- advertised leather/gear dress code
        'bc52bded-46c4-4f3a-81d4-8ecbb46fe80e'::uuid, -- explicitly male-only
        'c79fcbc0-43f8-453b-bcb5-aa6de7e01e6d'::uuid, -- advertised adult entertainment
        '5ecbad5c-d7f4-4b92-a045-8856c93444e0'::uuid, -- advertised fetish-themed events / conflicting access
        '8f5a943b-9120-45a2-bd3f-438bf7f7a0be'::uuid, -- reported temporary closure, reopening unconfirmed
        '4008a63e-2468-4965-8d74-10ecfd152d3d'::uuid  -- source-verified relocation, stale location
      )
      and v.review_status='approved' and v.seo_indexable is true and cat.catalog_indexable is true
      and v.closed_at is null and v.duplicate_of_id is null and v.country_id is not null
      and v.safety_gated is false and v.gated_location_private is false
      and v.category in ('bar','club','cafe','restaurant','hotel','community_center','event-venue','theater','gallery','salon','gym')
      and public.location_is_high_risk(v.country_id,v.city_id) is false
      -- The native risk predicate returns false for missing country profiles;
      -- fail closed on unknown legal safety instead of interpreting absence as safe.
      and exists(select 1 from public.geo_country_profiles cp where cp.place_id=v.country_id
        and cp.lgbti_criminalization->>'legal'='true'
        and lower(coalesce(cp.lgbti_criminalization->>'death_penalty',''))='no'
        and public.death_penalty_risk(cp.lgbti_criminalization)='none')
      and public.is_private_host_listing(v.booking_url,v.website) is false
      and (api_private.directory_visible('venue',v.id) is true
        or (api_private.directory_visible('venue',v.id) is false
          and dd.verdict in ('unchecked','review') and dd.locked is false
          and not exists(select 1 from public.search_documents sd where sd.entity_type='venue' and sd.entity_id=v.id)))
      and cardinality(coalesce(v.target_groups,'{}'::text[]))=0
      and coalesce(v.sensitivity_flags,'{}'::jsonb)='{}'::jsonb
      and not exists(select 1 from unnest(coalesce(v.tags,'{}'::text[]) || coalesce(v.amenities,'{}'::text[]) || coalesce(v.services,'{}'::text[])) t
        where lower(regexp_replace(btrim(t),'[ _]+','-','g')) = any(array[
          'adult','adult-entertainment','adult-only','adults-only','18+','21+','18-plus','21-plus','age-restricted',
          'cruising','cruising-area','darkroom','dark-room','sex','sex-club','sex-positive','sexual-health',
          'fetish','fetish-club','kink','leather','leather-bar','men-only','private','private-host',
          'private-host-listing','private-cabins','private-residence','private-home','private-club',
          'private-access','members-only','membership-required','restricted-access','access-restricted','appointment-only']))
      and not (q.proposed_value ?| array['leather-kink','sex-positive'])
      and not exists(select from jsonb_array_elements(q.citations) c where c->>'tag'='men-only')
      -- Manual/editorial target-area holds or existing field provenance are never overwritten.
      and not (coalesce(to_jsonb(v)->'field_provenance','{}'::jsonb) ? 'target_groups')
      and not (coalesce(to_jsonb(v)->'enrichment_status','{}'::jsonb) ?| array['manual_hold','manual_review_required','requires_confirm','force_review','governance_resolution','hard_blocker','target_groups'])
      -- Every exact source citation must still be a current public venue tag and
      -- a mapped canonical group. Any contradictory review hold excludes it.
      and not exists(select from jsonb_array_elements(q.citations) c
        where not exists(select from m join public.target_groups g on g.slug=m.tg
           where m.tag=c->>'tag' and m.tg=c->>'target_group'
            and m.tag in (select lower(t) from unnest(v.tags) t))
        or exists(select from public.tag_suggestions t
          where t.entity_id=v.id and t.entity_type in ('venue','venues')
            and lower(t.suggested_tag_name)=c->>'tag' and t.status in ('pending','rejected')))
      and jsonb_typeof(q.proposed_value)='array'
      and q.proposed_value @> (select jsonb_agg(distinct to_jsonb(c->>'target_group')) from jsonb_array_elements(q.citations) c)
      and q.proposed_value <@ (select jsonb_agg(distinct to_jsonb(c->>'target_group')) from jsonb_array_elements(q.citations) c)
  )
, base as (
 select e.id,e.venue_id,e.directory_public,v.tags,v.website,v.enrichment_status,v.slug,to_jsonb(v)||jsonb_build_object('target_groups',e.proposed_value) as j,e.proposed_value
 from eligible e join public.venues v on v.id=e.venue_id
), structured as (
 select distinct b.id,t.id tag_id,t.slug,x.field,x.label,jsonb_build_object('source_url',b.website,'excerpt',x.field||': '||x.label,'context',case x.field when 'target_groups' then 'audience' when 'services' then 'service' else 'feature' end,'facet',case x.field when 'target_groups' then 'audience' when 'services' then 'service' else 'feature' end,'origin','structured-field','fingerprint',md5(x.field||'|'||x.label)) evidence
 from base b cross join lateral (select a.field,jsonb_array_elements_text(b.j->a.field) label from (values('target_groups'),('services'),('amenities')) a(field) where jsonb_typeof(b.j->a.field)='array') x
 join public.unified_tags t on t.id=public.resolve_entity_tag(x.label)
 where x.field<>'amenities' or exists(select 1 from public.kink_filter_terms k where k.tag_id=t.id and k.enabled and k.amenity_slug=x.label)
), mapped as (
 select distinct b.id,t.id tag_id,t.slug,m.field,m.value label,jsonb_build_object('source_url',b.website,'excerpt',m.field||': '||m.value,'context','field','facet','field','origin','mapped-field','fingerprint',md5(m.field||'|'||m.value)) evidence
 from base b join public.entity_tag_field_map m on m.enabled and m.entity_type='venue'
 join public.unified_tags t on t.id=m.tag_id and t.status='active' and t.merged_into_id is null and not t.is_adult and not t.is_sensitive and coalesce(t.enrichment_status#>>'{directory_review,require_assignment_review}','false')<>'true'
 where case jsonb_typeof(b.j->m.field) when 'array' then (b.j->m.field)?m.value when 'string' then b.j->>m.field=m.value else false end
 and not exists(select 1 from structured s where s.id=b.id and s.slug=t.slug)
), rules as (
 select b.id,c.tag_id,c.slug,c.auto_apply,jsonb_build_object('fingerprint',c.fingerprint,'source_url',c.source_url,'excerpt',c.excerpt,'facet',c.facet,'context',c.context,'origin','catalogue-source-copy') evidence
 from base b cross join lateral public.entity_tag_candidates('venue',b.j->>'name',b.j->>'description',b.website) c
), merged_ev as (
 select id,slug,evidence,1 priority from structured union all select id,slug,evidence,2 from mapped union all select id,slug,evidence,3 from rules where auto_apply
), pred_ev as (
 select id,jsonb_object_agg(slug,evidence) evidence from (select distinct on(id,slug) id,slug,evidence from merged_ev order by id,slug,priority desc) p group by id
), expected as (
 select b.*,coalesce(p.evidence,'{}'::jsonb) as predicted_evidence,
 array(select distinct x from (select unnest(b.tags) x union select s.slug from structured s where s.id=b.id and s.field='target_groups') d order by x) expected_tags,
 array(select distinct x from (select t.slug x from unnest(b.tags) a join public.unified_tags t on t.id=public.resolve_entity_tag(a) union select s.slug from structured s where s.id=b.id union select m.slug from mapped m where m.id=b.id union select r.slug from rules r where r.id=b.id and r.auto_apply) d order by x) predicted_tags,
 coalesce(b.enrichment_status#>'{tagging_v1,evidence}','{}'::jsonb)||coalesce((select jsonb_object_agg(s.slug,s.evidence) from structured s where s.id=b.id and s.field='target_groups' and not s.slug=any(b.tags)),'{}'::jsonb) expected_evidence
 from base b left join pred_ev p on p.id=b.id
), checks as (
 select *, not exists(select 1 from public.tag_suggestions q where q.entity_id=b.venue_id and q.entity_type in ('venue','venues') and q.status in ('pending','rejected')) suggestion_safe,
 coalesce(b.website ~ '^https?://',false) source_safe,
 not exists(select 1 from rules r where r.id=b.id and not r.auto_apply) no_queue_candidate,
 not exists(select 1 from merged_ev x where x.id=b.id group by slug,priority having count(*)>1) no_ambiguous_evidence,
 (select count(*) from structured s join public.unified_tags t on t.id=s.tag_id where s.id=b.id and s.field='target_groups' and t.status='active' and t.merged_into_id is null and not t.is_adult and not t.is_sensitive and coalesce(t.enrichment_status#>>'{directory_review,require_assignment_review}','false')<>'true')=jsonb_array_length(b.proposed_value) mapped_safe,
 cardinality(b.tags)=cardinality(array(select distinct unnest(b.tags))) and predicted_tags=expected_tags and not exists(select 1 from unnest(b.tags) a left join public.unified_tags t on t.id=public.resolve_entity_tag(a) where t.slug is distinct from a) tags_safe,
 predicted_evidence=expected_evidence and not exists(select 1 from structured s where s.id=b.id and s.field='target_groups' and (s.slug=any(b.tags) or (b.enrichment_status#>'{tagging_v1,evidence}')?s.slug)) and b.enrichment_status#>'{tagging_v1,manual_added}'='[]'::jsonb and b.enrichment_status->'tagging_v1' ?& array['previous_tags','raw_input','previous_assignments','version','evidence','processed_at'] and b.enrichment_status#>'{tagging_v1,version}'='1'::jsonb evidence_safe
 from expected b
)
, finalchecks as (
 select b.*,
 not exists(select 1 from public.unified_tag_assignments a left join public.unified_tags t on t.id=a.tag_id where a.entity_id=b.venue_id and a.entity_type in ('venue','venues') and (
   a.entity_type<>'venues' or t.slug is null or not(t.slug=any(b.tags)) or
   (a.reviewed_at is null and (
      a.assignment_source is distinct from case when a.assignment_source='jev-review-v1' and not(b.predicted_evidence?t.slug) then a.assignment_source when b.predicted_evidence?t.slug then 'source-rule-v1' else 'legacy' end
      or a.assignment_context is distinct from coalesce(b.predicted_evidence#>>array[t.slug,'context'],a.assignment_context)
      or a.evidence is distinct from coalesce(b.predicted_evidence->t.slug,a.evidence)
   ))
 )) and not exists(select 1 from unnest(b.tags) tag where not exists(select 1 from public.unified_tag_assignments a join public.unified_tags t on t.id=a.tag_id where a.entity_id=b.venue_id and a.entity_type='venues' and t.slug=tag)) assignments_safe,
 not exists(select 1 from public.venue_tag_assignments a left join public.unified_tags t on t.id=a.tag_id where a.venue_id=b.venue_id and (t.slug is null or not(t.slug=any(b.tags)))) and not exists(select 1 from unnest(b.tags) tag where not exists(select 1 from public.venue_tag_assignments a join public.unified_tags t on t.id=a.tag_id where a.venue_id=b.venue_id and t.slug=tag)) venue_assignments_safe,
 public.listing_source_kind(b.website) is null and nullif(b.slug,'') is not null and (b.j->>'street') is not distinct from nullif(btrim(b.j->>'street'),'') and (b.j->>'house_number') is not distinct from nullif(btrim(b.j->>'house_number'),'') and (b.j->>'address_extra') is not distinct from nullif(btrim(b.j->>'address_extra'),'') and not exists(select 1 from public.kink_filter_terms k join public.unified_tags t on t.id=k.tag_id where k.enabled and (b.j->'amenities')?k.amenity_slug and not(t.slug=any(b.tags))) other_before_checks
 from checks b
)
, safe as (select f.id,f.venue_id,f.directory_public,f.expected_tags,f.expected_evidence,e.updated_at,e.tags,e.proposed_value,e.fully_reviewed,e.directory_snapshot from finalchecks f join eligible e on e.id=f.id where f.suggestion_safe and f.source_safe and f.no_queue_candidate and f.no_ambiguous_evidence and f.mapped_safe and f.tags_safe and f.evidence_safe and f.assignments_safe and f.venue_assignments_safe and f.other_before_checks)
 , plan as (
 select s.*,to_jsonb(v) old_row,
 coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.unified_tag_assignments a where a.entity_id=s.venue_id and a.entity_type in ('venue','venues')),'[]'::jsonb) old_assignments,
coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.venue_tag_assignments a where a.venue_id=s.venue_id),'[]'::jsonb) old_venue_assignments,
coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.tag_suggestions a where a.entity_id=s.venue_id and a.entity_type in ('venue','venues')),'[]'::jsonb) old_suggestions,
coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.search_documents a where a.entity_id=s.venue_id and a.entity_type='venue'),'[]'::jsonb) old_search,
coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.venue_quality_recompute_queue a where a.venue_id=s.venue_id),'[]'::jsonb) old_quality,
coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.search_reindex_queue a where a.entity_id=s.venue_id and a.entity_type='venue'),'[]'::jsonb) old_search_queue,
 coalesce((select jsonb_object_agg(t.id::text,s.expected_evidence->t.slug) from public.unified_tags t where t.slug=any(s.expected_tags) and not t.slug=any(s.tags) and t.status='active' and t.merged_into_id is null),'{}'::jsonb) new_assignments
 from safe s join public.venues v on v.id=s.venue_id
 where not exists(select 1 from public.venue_quality_recompute_queue q where q.venue_id=s.venue_id and (q.last_error is not null or q.attempts<>0))
 )
 select count(*),count(*) filter(where directory_public is true),count(*) filter(where directory_public is false),
 count(*) filter(where fully_reviewed),
 md5(dependency_digest||coalesce(string_agg(md5(to_jsonb(plan)::text),E'\n' order by id),'')),
 coalesce(array_agg(id order by id),'{}'::uuid[]),
 coalesce(array_agg(id order by id) filter(where directory_public is false),'{}'::uuid[]),
 coalesce(jsonb_object_agg(id::text,jsonb_build_object('public',directory_public,'decision',directory_snapshot)),'{}'::jsonb),
 coalesce(jsonb_object_agg(venue_id::text,to_jsonb(plan)),'{}'::jsonb)
 into eligible_n,public_n,internal_n,fully_reviewed_n,eligible_digest,eligible_ids,internal_ids,scope_by_id,effect_plan from plan;
  if not p_apply then
    return jsonb_build_object('cohort',expected_n,'open',open_total,'already_decided',expected_n-open_total,'eligible',eligible_n,'public_eligible',public_n,'internal_eligible',internal_n,'excluded',open_total-eligible_n,
      'all_cited_tags_reviewed',fully_reviewed_n,'eligible_digest',eligible_digest,
      'interpretation','owner-approved existing venue tags, visibility unchanged; no independent evidence claimed');
  end if;
  if eligible_n=0 or p_expected_eligible is distinct from eligible_n or p_expected_digest is distinct from eligible_digest then
    raise exception 'current eligible preview drift; no changes' using errcode='22023';
  end if;

  select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.venue_id),'')) into other_quality_digest
    from public.venue_quality_recompute_queue q where not effect_plan?q.venue_id::text;
  select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.id),'')) into other_search_q_digest from public.search_reindex_queue q where q.entity_type<>'venue' or not effect_plan?q.entity_id::text;
  select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.id),'')) into other_review_digest from public.entity_review_queue q;
  select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.singleton),'')) into search_stats_digest from public.search_reindex_drain_stats q;
  with changed as (
    update public.venues v set target_groups=array(select distinct x from jsonb_array_elements_text(q.proposed_value) x order by x)
    from public.entity_review_queue q where q.id=any(eligible_ids) and v.id=q.entity_id
      and cardinality(coalesce(v.target_groups,'{}'::text[]))=0 returning v.id
  ) select count(*) into changed_n from changed;
  select count(*) into mismatch_n from public.venues v
    cross join lateral (select effect_plan->v.id::text p) e
    where effect_plan?v.id::text and (
      (to_jsonb(v)-'updated_at') is distinct from
      (((e.p->'old_row')-'updated_at') || jsonb_build_object(
       'target_groups',(select jsonb_agg(distinct x order by x) from jsonb_array_elements(e.p->'proposed_value') x),
       'tags',e.p->'expected_tags',
       'enrichment_status',jsonb_set(e.p#>'{old_row,enrichment_status}','{tagging_v1}',
         (e.p#>'{old_row,enrichment_status,tagging_v1}')||jsonb_build_object('processed_at',now(),'evidence',e.p->'expected_evidence'))))
 or coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.unified_tag_assignments a where a.entity_id=v.id and a.entity_type in ('venue','venues') and not ((e.p->'new_assignments')?a.tag_id::text)),'[]'::jsonb) is distinct from e.p->'old_assignments'
 or coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.venue_tag_assignments a where a.venue_id=v.id and not ((e.p->'new_assignments')?a.tag_id::text)),'[]'::jsonb) is distinct from e.p->'old_venue_assignments'
 or coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.tag_suggestions a where a.entity_id=v.id and a.entity_type in ('venue','venues')),'[]'::jsonb) is distinct from e.p->'old_suggestions'
 or coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.search_documents a where a.entity_id=v.id and a.entity_type='venue'),'[]'::jsonb) is distinct from e.p->'old_search'

 or coalesce((select jsonb_object_agg(a.tag_id::text,to_jsonb(a)-'id'-'created_at'-'tag_id') from public.unified_tag_assignments a where a.entity_id=v.id and a.entity_type in ('venue','venues') and (e.p->'new_assignments')?a.tag_id::text),'{}'::jsonb) is distinct from
 coalesce((select jsonb_object_agg(x.key,jsonb_build_object('entity_id',v.id,'entity_type','venues','assignment_source','source-rule-v1','assignment_context','audience','evidence',x.value,'reviewed_at',null)) from jsonb_each(e.p->'new_assignments') x),'{}'::jsonb)
 or (select count(*) from public.unified_tag_assignments a where a.entity_id=v.id and a.entity_type in ('venue','venues') and (e.p->'new_assignments')?a.tag_id::text)<>(select count(*) from jsonb_object_keys(e.p->'new_assignments'))
 or exists(select 1 from public.unified_tag_assignments a where a.entity_id=v.id and a.entity_type in ('venue','venues') and (e.p->'new_assignments')?a.tag_id::text and a.created_at is distinct from now())
 or coalesce((select jsonb_agg(to_jsonb(a) order by to_jsonb(a)::text) from public.search_reindex_queue a where a.entity_id=v.id and a.entity_type='venue' and exists(select 1 from jsonb_array_elements(e.p->'old_search_queue') x where x->>'id'=a.id::text)),'[]'::jsonb) is distinct from e.p->'old_search_queue'
 or (select count(*) from public.search_reindex_queue a where a.entity_id=v.id and a.entity_type='venue' and not exists(select 1 from jsonb_array_elements(e.p->'old_search_queue') x where x->>'id'=a.id::text))<>1
 or exists(select 1 from public.search_reindex_queue a where a.entity_id=v.id and a.entity_type='venue' and not exists(select 1 from jsonb_array_elements(e.p->'old_search_queue') x where x->>'id'=a.id::text) and (a.created_at is distinct from now() or a.attempts<>0 or a.retry_after is not null))
 or not exists(select 1 from public.venue_quality_recompute_queue q where q.venue_id=v.id
     and q.reason='tag_changed' and q.enqueued_at=now() and q.attempts=0 and q.last_error is null)
 or coalesce((select array_agg(a.tag_id::text order by a.tag_id::text) from public.venue_tag_assignments a where a.venue_id=v.id and (e.p->'new_assignments')?a.tag_id::text),'{}'::text[]) is distinct from array(select jsonb_object_keys(e.p->'new_assignments') order by 1)
 or exists(select 1 from public.venue_tag_assignments a where a.venue_id=v.id and (e.p->'new_assignments')?a.tag_id::text and a.created_at is distinct from now())
 );
 if changed_n<>eligible_n or mismatch_n<>0 then raise exception 'audience exact derived mutation mismatch' using errcode='22023'; end if;
  if other_quality_digest is distinct from (select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.venue_id),'')) from public.venue_quality_recompute_queue q where not effect_plan?q.venue_id::text)
    then raise exception 'unrelated quality queue mutation' using errcode='22023'; end if;

  if other_search_q_digest is distinct from (select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.id),'')) from public.search_reindex_queue q where q.entity_type<>'venue' or not effect_plan?q.entity_id::text)
     or search_stats_digest is distinct from (select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.singleton),'')) from public.search_reindex_drain_stats q)
     or other_review_digest is distinct from (select md5(coalesce(string_agg(md5(to_jsonb(q)::text),E'\n' order by q.id),'')) from public.entity_review_queue q)
    then raise exception 'unexpected review or search queue mutation' using errcode='22023'; end if;
  -- Recheck actual directory visibility and decision revision after triggers;
  -- internal records must still have no public search document. Never change
  -- visibility decisions or directly update/remove index documents.
  select count(*) into mismatch_n from public.venues v join public.entity_review_queue q on q.entity_id=v.id
    left join api_private.directory_decisions dd on dd.kind='venue' and dd.entity_id=v.id
    left join public.venue_catalog_public cat on cat.id=v.id
    where q.id=any(eligible_ids) and (
      jsonb_build_object('public',api_private.directory_visible('venue',v.id),'decision',
        jsonb_build_object('verdict',dd.verdict,'locked',dd.locked,'revision',dd.revision)) is distinct from scope_by_id->q.id::text
      or cat.catalog_indexable is distinct from true
      or (q.id=any(internal_ids) and exists(select 1 from public.search_documents sd where sd.entity_type='venue' and sd.entity_id=v.id)));
  if mismatch_n<>0 then raise exception 'audience directory or index visibility drift' using errcode='22023'; end if;

  with approved as (
    update public.entity_review_queue set status='approved',reviewer_id=null,reviewed_at=statement_timestamp(),reviewer_note=review_note
    where id=any(eligible_ids) and status='open' returning id,entity_id,field,proposed_value,citations,confidence,model
  ), audited as (
    insert into public.venue_consensus_audit(venue_id,field,winning_value,winning_source,confidence,agreeing_sources,action,details)
    select entity_id,field,proposed_value,audit_source,confidence,array[]::text[],'auto_commit',
      jsonb_build_object('review_id',id,'decision','owner_approved_existing_tag_interpretation',
        'executed_by',actor,'individual_source_verification',false,'cohort_content_digest',expected_content,
        'citations',citations,'original_model',model,'eligible_digest',eligible_digest,
        'visibility_scope',case when id=any(internal_ids) then 'internal_directory_held' else 'public' end,
        'directory_visibility_unchanged',true,'derived_taxonomy_contract','exact-owner-approved-v2')
    from approved returning 1
  ) select (select count(*) from approved),(select count(*) from audited) into approved_n,audit_inserted;
  if approved_n<>eligible_n or audit_inserted<>eligible_n then
    raise exception 'audience approval audit mismatch' using errcode='22023';
  end if;
  return jsonb_build_object('cohort',expected_n,'already_decided',expected_n-open_total,'accepted',approved_n,'accepted_public',public_n,'accepted_internal',internal_n,'excluded',open_total-approved_n,
    'all_cited_tags_reviewed',fully_reviewed_n,'eligible_digest',eligible_digest);
end
$f$;

revoke all on function public.accept_exact_venue_audience_20270101(boolean,integer,text) from public,anon,service_role;
grant execute on function public.accept_exact_venue_audience_20270101(boolean,integer,text) to authenticated;
