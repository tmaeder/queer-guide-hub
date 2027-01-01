-- Stop generating venue audience proposals from imported/legacy tags alone.
-- Existing review evidence and all venue fields remain untouched. An external
-- evidence verifier must use a separately reviewed receipt-based intake.
create or replace function api_private.propose_venue_target_groups(p_limit int default 5000)
returns int
language plpgsql
security definer
set search_path = ''
as $f$
begin
  return 0;
end
$f$;

revoke all on function api_private.propose_venue_target_groups(int) from public, anon, authenticated;
grant execute on function api_private.propose_venue_target_groups(int) to service_role;

-- Exact, explicitly invoked retirement of the single historical tag-only
-- audience proposal cohort. No venue record or venue needs_attention changes.
-- Do not execute as part of this migration: operator invocation after CI and
-- independent native count/digest verification is required.
create or replace function api_private.retire_unproven_venue_audience_20270101()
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
  system_source constant text := 'system:tag-audience-map-retirement-20270101';
  retirement_note constant text := 'System retirement: internal tag inference only; no independent audience evidence. No venue fields changed.';
  n integer; distinct_entities integer; open_n integer; retired_n integer;
  invalid_n integer; id_digest text; content_digest text; audit_n integer;
  valid_audit_n integer; changed_n integer; audit_inserted integer;
begin
  -- Serialize the exact membership proof with writes; fail quickly under
  -- contention rather than blocking the review UI. Audit proof is locked too.
  lock table public.entity_review_queue in share row exclusive mode nowait;
  lock table public.venue_consensus_audit in share row exclusive mode nowait;

  select count(*), count(distinct entity_id),
         count(*) filter (where status='open' and reviewer_id is null
            and reviewer_note is null and reviewed_at is null),
         count(*) filter (where status='superseded' and reviewer_id is null
            and reviewer_note=retirement_note and reviewed_at is not null),
         count(*) filter (where not coalesce(case when jsonb_typeof(citations)='array' then
            jsonb_array_length(citations)>0 and not exists (
              select 1 from jsonb_array_elements(citations) as c
              where case when jsonb_typeof(c)='object' then
                c->>'source' is distinct from 'venue tags'
                or array(select jsonb_object_keys(c) order by 1) <> array['source','tag','target_group']
              else true end
            ) else false end,false)
            or confidence is distinct from 0.60),
         md5(string_agg(id::text,E'\n' order by id)),
         md5(string_agg(md5(concat_ws(E'\n',id,entity_type,entity_id,field,
            proposed_value::text,citations::text,confidence,model,created_at::text)),E'\n' order by id))
  into n,distinct_entities,open_n,retired_n,invalid_n,id_digest,content_digest
  from public.entity_review_queue
  where entity_type='venue' and field='target_groups' and model='tag-audience-map'
    and created_at=cohort_timestamp;

  if n<>expected_n or distinct_entities<>expected_n or invalid_n<>0
    or id_digest is distinct from expected_ids or content_digest is distinct from expected_content then
    raise exception 'Exact audience proposal cohort drift: no data changed' using errcode='22023';
  end if;

  -- Count all system-marker audits, including extra or damaged rows.
  select count(*) into audit_n from public.venue_consensus_audit
    where winning_source=system_source;
  if retired_n=expected_n then
    select count(*) into valid_audit_n
    from public.entity_review_queue q
    where q.entity_type='venue' and q.field='target_groups' and q.model='tag-audience-map'
      and q.created_at=cohort_timestamp and (
        select count(*) from public.venue_consensus_audit a
        where a.winning_source=system_source and a.venue_id=q.entity_id
          and a.field=q.field and a.winning_value=q.proposed_value and a.confidence=q.confidence
          and a.action='no_change' and a.agreeing_sources=array[]::text[]
          and a.details=jsonb_build_object('review_id',q.id,'reason','unsupported_internal_tag_inference',
            'original_model',q.model,'cohort_id_digest',expected_ids,'cohort_content_digest',expected_content)
      )=1;
    if audit_n<>expected_n or valid_audit_n<>expected_n then
      raise exception 'Audience retirement audit drift: no data changed' using errcode='22023';
    end if;
    return jsonb_build_object('retired',0,'already_retired',true,'count',expected_n);
  end if;
  if open_n<>expected_n or audit_n<>0 then
    raise exception 'Audience proposal status or audit drift: no data changed' using errcode='22023';
  end if;

  with changed as (
    update public.entity_review_queue
      set status='superseded', reviewer_id=null,reviewed_at=statement_timestamp(),reviewer_note=retirement_note
      where entity_type='venue' and field='target_groups' and model='tag-audience-map'
        and created_at=cohort_timestamp and status='open'
      returning id,entity_id,field,proposed_value,confidence,model
  ), audited as (
    insert into public.venue_consensus_audit
      (venue_id,field,winning_value,winning_source,confidence,agreeing_sources,action,details)
    select entity_id,field,proposed_value,system_source,confidence,array[]::text[],'no_change',
      jsonb_build_object('review_id',id,'reason','unsupported_internal_tag_inference',
        'original_model',model,'cohort_id_digest',expected_ids,'cohort_content_digest',expected_content)
    from changed returning 1
  )
  select (select count(*) from changed),(select count(*) from audited) into changed_n,audit_inserted;
  if changed_n<>expected_n or audit_inserted<>expected_n then
    raise exception 'Audience retirement atomic write count mismatch' using errcode='22023';
  end if;
  return jsonb_build_object('retired',changed_n,'already_retired',false,'count',expected_n);
end
$f$;

revoke all on function api_private.retire_unproven_venue_audience_20270101() from public,anon,authenticated;
grant execute on function api_private.retire_unproven_venue_audience_20270101() to service_role;
