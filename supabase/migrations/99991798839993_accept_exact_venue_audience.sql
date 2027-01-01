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
  actor uuid := auth.uid();
  n integer; distinct_entities integer; open_n integer; open_total integer; invalid_n integer;
  id_digest text; content_digest text;
  eligible_n integer; public_n integer; internal_n integer; eligible_digest text; fully_reviewed_n integer;
  audit_n integer; changed_n integer; approved_n integer; audit_inserted integer;
  eligible_ids uuid[]; internal_ids uuid[]; scope_by_id jsonb; before_rows jsonb; mismatch_n integer;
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
    lock table public.unified_tags,public.unified_tag_assignments,public.tag_suggestions in share mode nowait;
    -- Row-lock the reviewed venue set, never inspect or export protected details.
    perform v.id from public.venues v join public.entity_review_queue q on q.entity_id=v.id
      where q.entity_type='venue' and q.field='target_groups' and q.model='tag-audience-map'
        and q.created_at=cohort_timestamp
      order by v.id for update of v nowait;
  end if;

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
      and q.created_at=cohort_timestamp and q.status='open'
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
  select count(*),count(*) filter(where directory_public is true),count(*) filter(where directory_public is false),
    count(*) filter(where fully_reviewed),
    coalesce(md5(string_agg(md5(concat_ws(E'\n',id,venue_id,updated_at::text,to_jsonb(tags)::text,proposed_value::text,fully_reviewed,directory_public,directory_snapshot::text)),E'\n' order by id)),md5('')),
    coalesce(array_agg(id order by id),'{}'::uuid[]),
    coalesce(array_agg(id order by id) filter(where directory_public is false),'{}'::uuid[]),
    coalesce(jsonb_object_agg(id::text,jsonb_build_object('public',directory_public,'decision',directory_snapshot)),'{}'::jsonb)
  into eligible_n,public_n,internal_n,fully_reviewed_n,eligible_digest,eligible_ids,internal_ids,scope_by_id from eligible;

  if not p_apply then
    return jsonb_build_object('cohort',expected_n,'open',open_total,'already_decided',expected_n-open_total,'eligible',eligible_n,'public_eligible',public_n,'internal_eligible',internal_n,'excluded',open_total-eligible_n,
      'all_cited_tags_reviewed',fully_reviewed_n,'eligible_digest',eligible_digest,
      'interpretation','owner-approved existing venue tags, visibility unchanged; no independent evidence claimed');
  end if;
  if eligible_n=0 or p_expected_eligible is distinct from eligible_n or p_expected_digest is distinct from eligible_digest then
    raise exception 'current eligible preview drift; no changes' using errcode='22023';
  end if;

  -- Preserve all non-target columns, including needs_attention. The normal
  -- updated_at stamp is allowed; other trigger-induced changes fail closed.
  select jsonb_object_agg(v.id::text,to_jsonb(v)-'target_groups'-'updated_at') into before_rows
    from public.venues v join public.entity_review_queue q on q.entity_id=v.id where q.id=any(eligible_ids);
  with changed as (
    update public.venues v set target_groups=array(select distinct x from jsonb_array_elements_text(q.proposed_value) x order by x)
    from public.entity_review_queue q where q.id=any(eligible_ids) and v.id=q.entity_id
      and cardinality(coalesce(v.target_groups,'{}'::text[]))=0 returning v.id
  ) select count(*) into changed_n from changed;

  select count(*) into mismatch_n from public.venues v join public.entity_review_queue q on q.entity_id=v.id
    where q.id=any(eligible_ids) and ((to_jsonb(v)-'target_groups'-'updated_at') is distinct from before_rows->v.id::text
      or to_jsonb(v.target_groups) is distinct from to_jsonb(array(select distinct x from jsonb_array_elements_text(q.proposed_value) x order by x)));
  if changed_n<>eligible_n or mismatch_n<>0 then raise exception 'audience record mutation mismatch' using errcode='22023'; end if;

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
        'directory_visibility_unchanged',true)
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
