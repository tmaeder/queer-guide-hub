-- Local Stage A candidate only. No canonical source, claim or publication changes.
set local lock_timeout = '5s';

create table api_private.personality_manual_receipt_decisions (
  receipt_id uuid primary key references api_private.personality_manual_receipts(id) on delete cascade,
  case_id uuid not null,
  case_fingerprint text not null,
  case_version text not null check (case_version ~ '^(0|[1-9][0-9]*)$'),
  receipt_snapshot_fingerprint text not null check (length(receipt_snapshot_fingerprint)=64),
  record_version text not null check (record_version ~ '^(0|[1-9][0-9]*)$'),
  publication_fingerprint text not null check (length(publication_fingerprint)=64),
  review_fingerprint text not null check (length(review_fingerprint)=64),
  outcome text not null check (outcome in ('accept_for_promotion','reject','needs_changes')),
  reason text not null check (reason in ('public_first_person','authoritative_historical',
    'official_public_profession','documented_public_representation','wrong_person',
    'not_public','insufficient_evidence','field_mismatch','unsafe_or_ambiguous')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz not null default clock_timestamp()
);
alter table api_private.personality_manual_receipt_decisions enable row level security;
revoke all on table api_private.personality_manual_receipt_decisions from public,anon,authenticated,service_role;

-- Native routine reconciliations write updated_at every pass. A separate
-- substantive case token preserves exact retries across no-op refreshes while
-- invalidating an active→inactive→active or evidence A→B→A transition.
create sequence api_private.personality_receipt_review_case_version_seq as bigint minvalue 1 no cycle cache 1;
revoke all on sequence api_private.personality_receipt_review_case_version_seq from public,anon,authenticated,service_role;
create table api_private.personality_receipt_review_case_versions (
  case_id uuid primary key references public.admin_review_cases(id) on delete cascade,
  version bigint not null check (version>0)
);
alter table api_private.personality_receipt_review_case_versions enable row level security;
revoke all on table api_private.personality_receipt_review_case_versions from public,anon,authenticated,service_role;
create function api_private.advance_personality_receipt_review_case_version()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
  if tg_op='UPDATE' and (to_jsonb(old)-'updated_at') is not distinct from (to_jsonb(new)-'updated_at') then
    return null;
  end if;
  insert into api_private.personality_receipt_review_case_versions(case_id,version)
  values (new.id,nextval('api_private.personality_receipt_review_case_version_seq'::regclass))
  on conflict(case_id) do update set version=excluded.version;
  return null;
end;
$fn$;
revoke all on function api_private.advance_personality_receipt_review_case_version()
  from public,anon,authenticated,service_role;
create trigger personality_receipt_review_case_version_insert
  after insert on public.admin_review_cases for each row
  when (new.review_queue_type='personality-publication')
  execute function api_private.advance_personality_receipt_review_case_version();
create trigger personality_receipt_review_case_version_update
  after update on public.admin_review_cases for each row
  when (old.review_queue_type='personality-publication' or new.review_queue_type='personality-publication')
  execute function api_private.advance_personality_receipt_review_case_version();

-- Only actual nonanonymous authenticated admin with a current role row.
create function api_private.personality_manual_receipt_reviewer()
returns uuid language plpgsql set search_path='' as $fn$
declare actor uuid := auth.uid();
begin
  if actor is null or current_setting('role',true) is distinct from 'authenticated'
    or auth.jwt()->>'role' is distinct from 'authenticated'
    or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    or current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Receipt review unavailable' using errcode='42501';
  end if;
  perform 1 from public.user_roles where user_id=actor and role='admin'::public.app_role for share nowait;
  if not found then raise exception 'Receipt review unavailable' using errcode='42501'; end if;
  return actor;
end;
$fn$;

-- Lock order mirrors native review-case decision: case then personality.
-- NOWAIT avoids waiting while holding a preceding lock against concurrent workflow.
create function api_private.personality_manual_receipt_review_context(
  p_case_id uuid, p_receipt_id uuid, p_case_fingerprint text
)
returns jsonb language plpgsql set search_path='' as $fn$
declare
  actor uuid;
  c public.admin_review_cases%rowtype;
  p public.personalities%rowtype;
  r api_private.personality_manual_receipts%rowtype;
  d api_private.personality_manual_receipt_decisions%rowtype;
  live_item jsonb;
  publication jsonb;
  receipt_snapshot jsonb;
  review_fingerprint text;
  case_version text;
begin
  actor := api_private.personality_manual_receipt_reviewer();
  select * into c from public.admin_review_cases where id=p_case_id for update nowait;
  if not found or c.active is distinct from true or c.family is distinct from 'record'
    or c.stage is distinct from 'ready' or c.required_role is distinct from 'admin'
    or c.review_queue_type is distinct from 'personality-publication'
    or c.review_member_count is distinct from 1
    or c.item->>'status' is distinct from 'pending'
    or c.fingerprint is distinct from p_case_fingerprint
    or nullif(c.fingerprint,'') is null
    or not coalesce(public.review_case_can_read(c.required_role),false)
    or not coalesce(public.review_case_sources_authorized(c.members),false) then
    raise exception 'Receipt review unavailable or stale' using errcode='PT409';
  end if;
  perform 1 from public.admin_review_sources where queue_key='personality-publication'
    and active and min_role='admin'::public.app_role and view_name='admin_review_src_personality_publication'
    and risk='safety' and can_reopen is false for share nowait;
  if not found then raise exception 'Receipt review unavailable' using errcode='42501'; end if;
  if coalesce(c.item->>'entity_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or c.item->>'id' is distinct from c.item->>'entity_id'
    or c.members->0->>'entity_id' is distinct from c.item->>'entity_id'
    or c.members->0->>'id' is distinct from c.item->>'id'
    or c.members->0->>'queue_type' is distinct from 'personality-publication' then
    raise exception 'Receipt review unavailable or stale' using errcode='PT409';
  end if;
  select * into p from public.personalities where id=(c.item->>'entity_id')::uuid for update nowait;
  if not found or p.enrichment_status->'personhood'->>'verdict' is distinct from 'person'
    or p.birth_date is null or p.birth_date > current_date - interval '18 years'
    or p.is_living is null
    or (p.is_living=false and (p.death_date is null or p.death_date>current_date
      or p.death_date < p.birth_date + interval '18 years'))
    or (p.is_living=true and p.death_date is not null) then
    -- Unknown personhood/age is held; a receipt must never stand in for those gates.
    raise exception 'Receipt review unavailable or stale' using errcode='PT409';
  end if;
  publication := api_private.personality_publication_request_snapshot(p.id,true);
  if publication->>'state' is distinct from 'already_queued'
    or publication->>'case_id' is distinct from c.id::text
    or exists(select 1 from public.admin_review_cases k where k.active and k.id<>c.id
      and k.review_queue_type='personality-publication' and k.item->>'entity_id'=p.id::text)
    or exists(select 1 from public.admin_review_decisions a where a.queue_key='review-case' and a.item_id=c.id) then
    raise exception 'Receipt review unavailable or stale' using errcode='PT409';
  end if;
  live_item := public.admin_review_item('personality-publication',p.id);
  if live_item is null or live_item->>'status' is distinct from 'pending'
    or exists(select 1 from jsonb_each(live_item) k
      where (c.item->k.key) is distinct from k.value
        or (c.members->0->k.key) is distinct from k.value) then
    raise exception 'Receipt review unavailable or stale' using errcode='PT409';
  end if;
  select * into r from api_private.personality_manual_receipts
    where id=p_receipt_id and personality_id=p.id for update nowait;
  if not found or r.submitted_by is null or r.submitted_by=actor or r.state is distinct from 'pending' then
    raise exception 'Independent receipt review unavailable' using errcode='42501';
  end if;
  receipt_snapshot := api_private.personality_manual_receipt_snapshot(p.id,r.field_name,true);
  if receipt_snapshot->>'fingerprint' is distinct from r.snapshot_fingerprint
    or receipt_snapshot->>'field_value' is distinct from r.field_value
    or receipt_snapshot->'identity' is distinct from r.identity_snapshot
    or receipt_snapshot->>'connection_basis' is distinct from r.connection_basis
    or r.receipt_fingerprint is distinct from encode(sha256(convert_to(jsonb_build_array(
      r.source_url,r.source_title,r.source_language,to_jsonb(r.quote_excerpts),r.connection_basis
    )::text,'UTF8')),'hex') then
    raise exception 'Receipt review unavailable or stale' using errcode='PT409';
  end if;
  select coalesce((select version::text from api_private.personality_receipt_review_case_versions
    where case_id=c.id),'0') into case_version;
  review_fingerprint := encode(sha256(convert_to(jsonb_build_array(
    c.id,c.fingerprint,case_version,to_jsonb(c)-'updated_at',publication->>'fingerprint',
    receipt_snapshot->>'record_version',to_jsonb(r)
  )::text,'UTF8')),'hex');
  select * into d from api_private.personality_manual_receipt_decisions where receipt_id=r.id;
  return jsonb_build_object('case_id',c.id,'case_fingerprint',c.fingerprint,'case_version',case_version,
    'record_version',receipt_snapshot->>'record_version','publication_fingerprint',publication->>'fingerprint',
    'receipt_snapshot_fingerprint',r.snapshot_fingerprint,'review_fingerprint',review_fingerprint,
    'receipt_id',r.id,'personality_id',p.id,'field_name',r.field_name,'field_value',r.field_value,
    'source_url',r.source_url,'source_title',r.source_title,'source_language',r.source_language,
    'quote_excerpts',r.quote_excerpts,'connection_basis',r.connection_basis,
    'identity_snapshot',r.identity_snapshot,
    'historical_person',coalesce(p.is_living=false and p.death_date<current_date,false),
    'decision_current',d.review_fingerprint is not null and d.review_fingerprint=review_fingerprint,
    'state',coalesce(d.outcome,'awaiting_independent_review'),
    'scope','private_receipt_decision_only');
end;
$fn$;

create function api_private.get_personality_manual_receipt_review(
  p_case_id uuid,p_receipt_id uuid,p_case_fingerprint text
)
returns jsonb language sql security definer set search_path='' as $fn$
  select api_private.personality_manual_receipt_review_context($1,$2,$3);
$fn$;

create function api_private.decide_personality_manual_receipt_review(
  p_case_id uuid,p_receipt_id uuid,p_case_fingerprint text,p_expected_review_fingerprint text,
  p_outcome text,p_reason text,p_confirmed boolean
)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
  ctx jsonb;
  actor uuid;
  d api_private.personality_manual_receipt_decisions%rowtype;
begin
  actor := api_private.personality_manual_receipt_reviewer();
  if p_confirmed is distinct from true or p_outcome is null or p_reason is null
    or p_outcome not in ('accept_for_promotion','reject','needs_changes')
    or (p_outcome='accept_for_promotion' and p_reason not in ('public_first_person','authoritative_historical','official_public_profession','documented_public_representation'))
    or (p_outcome<>'accept_for_promotion' and p_reason not in ('wrong_person','not_public','insufficient_evidence','field_mismatch','unsafe_or_ambiguous')) then
    raise exception 'Explicit single-receipt decision required' using errcode='22023';
  end if;
  ctx := api_private.personality_manual_receipt_review_context(p_case_id,p_receipt_id,p_case_fingerprint);
  if ctx->>'review_fingerprint' is distinct from p_expected_review_fingerprint then
    raise exception 'Receipt review is stale' using errcode='PT409';
  end if;
  if p_outcome='accept_for_promotion' and (
    (ctx->>'connection_basis'='identity' and p_reason not in ('public_first_person','authoritative_historical'))
    or (ctx->>'connection_basis' is not null and p_reason='official_public_profession')
    or (ctx->>'field_name'='pronouns' and p_reason<>'public_first_person')
    or (p_reason='authoritative_historical' and ctx->>'historical_person' is distinct from 'true')
  ) then raise exception 'Source review basis cannot support this exact field' using errcode='22023'; end if;
  -- The receipt row and case locks serialize the unique one-decision-per-receipt
  -- invariant with competing decisions. Existing decisions are never overwritten.
  select * into d from api_private.personality_manual_receipt_decisions where receipt_id=p_receipt_id;
  if found then
    if d.decided_by is distinct from actor or d.review_fingerprint is distinct from p_expected_review_fingerprint
      or d.outcome is distinct from p_outcome or d.reason is distinct from p_reason then
      raise exception 'Receipt already decided or review is stale' using errcode='PT409';
    end if;
    return jsonb_build_object('state',d.outcome,'already_decided',true,'receipt_id',d.receipt_id,
      'scope','private_receipt_decision_only');
  end if;
  insert into api_private.personality_manual_receipt_decisions(receipt_id,case_id,case_fingerprint,case_version,
    receipt_snapshot_fingerprint,record_version,publication_fingerprint,review_fingerprint,
    outcome,reason,decided_by)
  values (p_receipt_id,p_case_id,p_case_fingerprint,ctx->>'case_version',ctx->>'receipt_snapshot_fingerprint',
    ctx->>'record_version',ctx->>'publication_fingerprint',p_expected_review_fingerprint,
    p_outcome,p_reason,actor);
  insert into public.cms_audit_log(source_table,source_id,action,actor_id,metadata)
  values ('personalities',(ctx->>'personality_id')::uuid,'personality_manual_receipt_review_decided',actor,
    jsonb_build_object('event','private_receipt_review','receipt_id',p_receipt_id,'case_id',p_case_id,
      'field_name',ctx->>'field_name','outcome',p_outcome));
  return jsonb_build_object('state',p_outcome,'already_decided',false,'receipt_id',p_receipt_id,
    'scope','private_receipt_decision_only');
end;
$fn$;

create function public.get_personality_manual_receipt_review(p_case_id uuid,p_receipt_id uuid,p_case_fingerprint text)
returns jsonb language sql security invoker set search_path='' as $fn$
  select api_private.get_personality_manual_receipt_review($1,$2,$3);
$fn$;
create function public.decide_personality_manual_receipt_review(p_case_id uuid,p_receipt_id uuid,p_case_fingerprint text,p_expected_review_fingerprint text,p_outcome text,p_reason text,p_confirmed boolean)
returns jsonb language sql security invoker set search_path='' as $fn$
  select api_private.decide_personality_manual_receipt_review($1,$2,$3,$4,$5,$6,$7);
$fn$;
revoke all on function api_private.personality_manual_receipt_reviewer(),
  api_private.personality_manual_receipt_review_context(uuid,uuid,text),
  api_private.get_personality_manual_receipt_review(uuid,uuid,text),
  api_private.decide_personality_manual_receipt_review(uuid,uuid,text,text,text,text,boolean),
  public.get_personality_manual_receipt_review(uuid,uuid,text),
  public.decide_personality_manual_receipt_review(uuid,uuid,text,text,text,text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function api_private.get_personality_manual_receipt_review(uuid,uuid,text),
  api_private.decide_personality_manual_receipt_review(uuid,uuid,text,text,text,text,boolean),
  public.get_personality_manual_receipt_review(uuid,uuid,text),
  public.decide_personality_manual_receipt_review(uuid,uuid,text,text,text,text,boolean)
  to authenticated;

