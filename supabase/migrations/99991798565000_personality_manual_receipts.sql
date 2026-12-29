-- Phase 1: private, non-fetching staff-submitted personality evidence receipts.
-- No personality, source, claim, queue, verification or publication fields are changed.
-- A private sidecar records actual identity/supported-field/eligibility changes.
-- Source URLs are untrusted TEXT. There is no fetch, link preview, promotion or UI
-- in this migration. A separate, security-reviewed phase must handle those.
set local lock_timeout = '15s';

create table api_private.personality_manual_receipts (
  id uuid primary key default gen_random_uuid(),
  personality_id uuid not null references public.personalities(id) on delete cascade,
  field_name text not null check (field_name in
    ('description','lgbti_details','lgbti_connection','bio','profession','pronouns')),
  field_value text not null check (length(field_value) between 1 and 20000),
  identity_snapshot jsonb not null,
  snapshot_fingerprint text not null check (snapshot_fingerprint ~ '^[0-9a-f]{64}$'),
  receipt_fingerprint text not null check (receipt_fingerprint ~ '^[0-9a-f]{64}$'),
  source_url text not null check (length(source_url) between 12 and 2048),
  source_title text not null check (length(source_title) between 3 and 250),
  source_language text not null check (source_language ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})?$'),
  quote_excerpts text[] not null check (cardinality(quote_excerpts) between 1 and 4),
  connection_basis text check (connection_basis in ('identity','activism','allyship','cultural_work')),
  state text not null default 'pending' check (state in ('pending','superseded','rejected')),
  -- Match cms_audit_log's actor deletion semantics. The authenticated submitter
  -- is mandatory on intake; normal user-account deletion may remove that FK.
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  unique (personality_id, field_name, snapshot_fingerprint, receipt_fingerprint)
);

alter table api_private.personality_manual_receipts enable row level security;
-- No direct table policy. Even staff must use the narrow audited RPCs.
revoke all on table api_private.personality_manual_receipts from public, anon, authenticated, service_role;

create index personality_manual_receipts_field_time_idx
  on api_private.personality_manual_receipts (personality_id, field_name, submitted_at desc, id desc);

comment on table api_private.personality_manual_receipts is
  'Private pending staff evidence intake; not verified claims, not worker input, never part of public projections. Receipts removed on legitimate parent deletion.';

-- A durable change token for the exact relevant fields. The live personalities
-- table has no guaranteed updated_at trigger, and PostgreSQL tuple/XID values
-- are not durable identifiers across vacuum, rewrites and wraparound.
-- Existing records start at token 0; no historical rows are rewritten/backfilled.
-- New records and actual supported-field, identity or eligibility changes get a
-- never-reused token. Unrelated maintenance updates do not advance the token.
create sequence api_private.personality_manual_receipt_version_seq as bigint
  minvalue 1 no cycle cache 1;
revoke all on sequence api_private.personality_manual_receipt_version_seq
  from public, anon, authenticated, service_role;

create table api_private.personality_manual_receipt_versions (
  personality_id uuid primary key references public.personalities(id) on delete cascade,
  version bigint not null check (version > 0)
);
alter table api_private.personality_manual_receipt_versions enable row level security;
revoke all on table api_private.personality_manual_receipt_versions
  from public, anon, authenticated, service_role;
comment on table api_private.personality_manual_receipt_versions is
  'Private server-owned evidence version; one row per personality changed since activation. Initial absent token is 0.';

create function api_private.advance_personality_manual_receipt_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  -- Existing table-row locks serialize all writes with the receipt RPC.
  -- Sequence values may be skipped on rollback; reuse/cycling is prohibited.
  insert into api_private.personality_manual_receipt_versions (personality_id, version)
  values (new.id, nextval('api_private.personality_manual_receipt_version_seq'::regclass))
  on conflict (personality_id)
    do update set version = excluded.version;
  return null;
end;
$function$;
revoke all on function api_private.advance_personality_manual_receipt_version()
  from public, anon, authenticated, service_role;

-- INSERT must assign a fresh token even when a legitimate deletion/recreation
-- reuses an ID. DELETE only cascades the private sidecar; the audit stays intact.
create trigger personality_manual_receipt_version_insert
  after insert on public.personalities for each row
  execute function api_private.advance_personality_manual_receipt_version();

-- Exact value comparison avoids side effects from unrelated/no-op writes.
-- Inspect the final row after other before-triggers, not submitted values.
-- No UPDATE OF filter: other BEFORE triggers can change a relevant field on
-- updates targeting an unrelated column. The WHEN predicate restricts actual
-- trigger execution and sidecar writes to changes in relevant values only.
create trigger personality_manual_receipt_version_update
  after update on public.personalities for each row
  when (
    row(old.name, old.wikidata_qid, old.birth_date, old.description,
      old.lgbti_details, old.lgbti_connection, old.bio, old.profession,
      old.pronouns, old.visibility, old.review_status, old.verification_status,
      old.duplicate_of_id, old.is_adult, old.sanctions_status,
      old.enrichment_status->'personhood'->>'verdict')
    is distinct from
    row(new.name, new.wikidata_qid, new.birth_date, new.description,
      new.lgbti_details, new.lgbti_connection, new.bio, new.profession,
      new.pronouns, new.visibility, new.review_status, new.verification_status,
      new.duplicate_of_id, new.is_adult, new.sanctions_status,
      new.enrichment_status->'personhood'->>'verdict')
  )
  execute function api_private.advance_personality_manual_receipt_version();

-- Both RPCs require an authenticated, non-anonymous human staff request and live
-- DB role membership, not editable user metadata or an old JWT staff claim.
-- The FOR SHARE lock serializes submission/read with a concurrent role removal.
create function api_private.personality_manual_receipt_staff()
returns uuid
language plpgsql
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null
    or current_setting('role', true) is distinct from 'authenticated'
    or (auth.jwt()->>'role') is distinct from 'authenticated'
    or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;
  perform 1 from public.user_roles
    where user_id = v_actor and role in ('admin'::public.app_role, 'moderator'::public.app_role)
    for share;
  if not found then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;
  return v_actor;
end;
$function$;

-- Read and submit share the exact same scope and canonical snapshot.
-- The current record version prevents a field change and subsequent revert
-- from revalidating an old selection. No caller-supplied identity is stored.
create function api_private.personality_manual_receipt_snapshot(
  p_personality_id uuid, p_field_name text, p_write_lock boolean
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  r public.personalities%rowtype;
  v_value text;
  v_identity jsonb;
  v_snapshot jsonb;
  v_basis text;
  v_version text;
begin
  if p_field_name is null or p_field_name not in
    ('description','lgbti_details','lgbti_connection','bio','profession','pronouns') then
    raise exception 'Unsupported evidence field' using errcode = '22023';
  end if;

  if p_write_lock then
    select * into r from public.personalities where id = p_personality_id for update;
  else
    select * into r from public.personalities where id = p_personality_id for share;
  end if;

  -- Intentionally the same error for unknown, archived, public, duplicate,
  -- adult, non-person, sanctioned, missing/malformed-QID or otherwise ineligible rows.
  -- This phase is private draft evidence only, not public profile correction.
  if not found or r.duplicate_of_id is not null
    or coalesce(r.visibility, '') not in ('draft','private')
    or coalesce(r.review_status, '') not in ('pending','approved','manually_verified')
    or r.verification_status is distinct from 'pending'
    or r.is_adult is distinct from false
    or coalesce(r.enrichment_status->'personhood'->>'verdict','') = 'non_person'
    or r.sanctions_status is not null
    or coalesce(r.wikidata_qid, '') !~ '^Q[1-9][0-9]*$'
    or nullif(btrim(r.name), '') is null then
    raise exception 'Evidence intake unavailable for this record' using errcode = '22023';
  end if;

  v_value := to_jsonb(r)->>p_field_name;
  if nullif(btrim(v_value), '') is null or length(v_value) > 20000 then
    raise exception 'Save the exact supported field before submitting evidence' using errcode = '22023';
  end if;

  if p_field_name in ('lgbti_connection','lgbti_details') then
    v_basis := case r.lgbti_connection
      when 'community_member' then 'identity'
      when 'activist' then 'activism'
      when 'ally' then 'allyship'
      when 'representation' then 'cultural_work'
      else null end;
    if v_basis is null then
      raise exception 'An eligible connection category must be saved first' using errcode = '22023';
    end if;
  end if;
  v_identity := api_private.personality_editorial_identity(to_jsonb(r));
  -- Read only after holding the personality lock. In an existing untouched
  -- row, the missing private sidecar is the initial version, not a wildcard.
  -- Preserve bigint accuracy by serializing as text in the snapshot.
  select coalesce((select version::text
    from api_private.personality_manual_receipt_versions
    where personality_id = r.id), '0') into v_version;
  v_snapshot := jsonb_build_object(
    'personality_id', r.id, 'field_name', p_field_name,
    'field_value', v_value, 'identity', v_identity,
    'record_version', v_version,
    'visibility', r.visibility, 'review_status', r.review_status,
    'verification_status', r.verification_status,
    'connection_basis', v_basis
  );
  return v_snapshot || jsonb_build_object('fingerprint',
    encode(sha256(convert_to(v_snapshot::text, 'UTF8')), 'hex'));
end;
$function$;

-- Conservative URL SHAPE only. No DNS lookup or proof of public reachability.
-- Reject query strings/fragments (including credential-bearing query strings),
-- port/credentials, non-DNS host syntax, local/reserved suffixes, numeric IPs,
-- whitespace and control/backslash escapes. Keep exact path; lowercase host.
-- A future fetcher must independently perform complete SSRF/DNS/redirect checks.
create function api_private.personality_manual_receipt_url(p_url text)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_url text := btrim(p_url);
  v_host text;
begin
  if v_url is null or length(v_url) not between 12 and 2048
    or v_url !~ '^https://[^/]+(/[^?#]*)?$'
    or v_url ~ '[[:space:][:cntrl:]?#@<>]'
    or position(chr(92) in v_url) > 0
    or v_url ~* '%(0[0-9a-f]|1[0-9a-f]|7f|5c|23|3f|25)' then
    raise exception 'Invalid source URL' using errcode = '22023';
  end if;
  if position('%' in regexp_replace(v_url, '%[0-9A-Fa-f]{2}', '', 'g')) > 0 then
    raise exception 'Invalid source URL' using errcode = '22023';
  end if;
  v_host := lower(substring(v_url from '^https://([^/]+)'));
  if v_host is null or length(v_host) > 253
    or v_host !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]{2,63}$'
    or v_host ~ '(^|[.])(localhost|local|internal|invalid|test|example|onion|home|lan|corp|arpa)$'
    or v_host ~ '(^|[.])example[.](com|net|org)$' then
    raise exception 'Invalid source URL' using errcode = '22023';
  end if;
  return 'https://' || v_host || substr(v_url, length('https://') + length(v_host) + 1);
end;
$function$;

create function api_private.get_personality_manual_receipts(
  p_personality_id uuid, p_field_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_snapshot jsonb;
  v_receipts jsonb;
  v_has_more boolean;
begin
  perform api_private.personality_manual_receipt_staff();
  v_snapshot := api_private.personality_manual_receipt_snapshot(p_personality_id, p_field_name, false);

  -- Exact requested record/field only; limited to 50 newest receipts.
  -- Old evidence remains immutable; stale is derived from the current snapshot.
  select count(*) > 50, coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'state', q.state, 'field_value', q.field_value,
    'identity_snapshot', q.identity_snapshot, 'snapshot_fingerprint', q.snapshot_fingerprint,
    'source_url', q.source_url, 'source_title', q.source_title, 'source_language', q.source_language,
    'quote_excerpts', q.quote_excerpts, 'connection_basis', q.connection_basis,
    'submitted_at', q.submitted_at, 'stale', q.snapshot_fingerprint <> (v_snapshot->>'fingerprint')
  ) order by q.submitted_at desc, q.id desc) filter (where q.n <= 50), '[]'::jsonb) into v_has_more, v_receipts
  from (
    select r.*, row_number() over (order by submitted_at desc, id desc) as n
    from api_private.personality_manual_receipts r
    where personality_id = p_personality_id and field_name = p_field_name
    order by submitted_at desc, id desc limit 51
  ) q;

  return jsonb_build_object('snapshot', v_snapshot, 'receipts', v_receipts, 'has_more', v_has_more,
    'scope', 'private_pending_staff_evidence_only');
end;
$function$;

create function api_private.submit_personality_manual_receipt(
  p_personality_id uuid, p_field_name text, p_expected_fingerprint text,
  p_source_url text, p_source_title text, p_source_language text,
  p_quote_excerpts text[], p_connection_basis text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid;
  v_snapshot jsonb;
  v_url text;
  v_title text := btrim(p_source_title);
  v_language text := lower(btrim(p_source_language));
  v_quotes text[];
  v_receipt_fingerprint text;
  v_id uuid;
  v_state text;
begin
  v_actor := api_private.personality_manual_receipt_staff();
  v_snapshot := api_private.personality_manual_receipt_snapshot(p_personality_id, p_field_name, true);
  if p_expected_fingerprint is distinct from v_snapshot->>'fingerprint' then
    raise exception 'Evidence snapshot is stale' using errcode = '40001';
  end if;
  v_url := api_private.personality_manual_receipt_url(p_source_url);
  if v_title is null or length(v_title) not between 3 and 250 or v_title ~ '[[:cntrl:]<>]'
    or v_language is null or v_language !~ '^[a-z]{2,3}(-[a-z0-9]{2,8})?$'
    or p_quote_excerpts is null or array_ndims(p_quote_excerpts) is distinct from 1
    or cardinality(p_quote_excerpts) not between 1 and 4 then
    raise exception 'Invalid source evidence' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_quote_excerpts) e
    where e is null or length(btrim(e)) not between 5 and 1000
      or e ~ '[<>]'
      or regexp_replace(e, E'[\\n\\r\\t]', '', 'g') ~ '[[:cntrl:]]')
    or (select sum(length(e)) from unnest(p_quote_excerpts) e) > 2500 then
    raise exception 'Invalid source excerpts' using errcode = '22023';
  end if;
  if p_connection_basis is distinct from (v_snapshot->>'connection_basis') then
    raise exception 'Source connection basis does not match the saved category' using errcode = '22023';
  end if;
  select array_agg(btrim(e) order by position) into v_quotes
    from unnest(p_quote_excerpts) with ordinality as x(e, position);

  v_receipt_fingerprint := encode(sha256(convert_to(jsonb_build_array(
    v_url, v_title, v_language, to_jsonb(v_quotes), p_connection_basis
  )::text, 'UTF8')), 'hex');
  insert into api_private.personality_manual_receipts (
    personality_id, field_name, field_value, identity_snapshot, snapshot_fingerprint,
    receipt_fingerprint, source_url, source_title, source_language, quote_excerpts,
    connection_basis, submitted_by
  ) values (
    p_personality_id, p_field_name, v_snapshot->>'field_value', v_snapshot->'identity',
    v_snapshot->>'fingerprint', v_receipt_fingerprint, v_url, v_title, v_language,
    v_quotes, p_connection_basis, v_actor
  ) on conflict (personality_id, field_name, snapshot_fingerprint, receipt_fingerprint)
    do nothing returning id into v_id;

  if v_id is null then
    select id, state into v_id, v_state from api_private.personality_manual_receipts
      where personality_id = p_personality_id and field_name = p_field_name
        and snapshot_fingerprint = v_snapshot->>'fingerprint'
        and receipt_fingerprint = v_receipt_fingerprint;
    return jsonb_build_object('id', v_id, 'already_submitted', true, 'state', v_state,
      'scope', 'private_pending_staff_evidence_only');
  end if;

  -- Atomically record only the minimal receipt identifier and field. Never put
  -- the URL/quote/title/value in the broader CMS audit or claim repair stream.
  insert into public.cms_audit_log (source_table, source_id, action, actor_id, metadata)
  values ('personalities', p_personality_id, 'personality_manual_receipt_submitted', v_actor,
    jsonb_build_object('receipt_id', v_id, 'field_name', p_field_name,
      'state', 'pending', 'event', 'evidence_intake'));
  return jsonb_build_object('id', v_id, 'already_submitted', false, 'state', 'pending',
    'scope', 'private_pending_staff_evidence_only');
end;
$function$;

-- Public PostgREST wrappers are SECURITY INVOKER; the only bypass occurs inside
-- private functions with current staff checks. No broad role/table grants.
create function public.get_personality_manual_receipts(
  p_personality_id uuid, p_field_name text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select api_private.get_personality_manual_receipts($1, $2);
$function$;

create function public.submit_personality_manual_receipt(
  p_personality_id uuid, p_field_name text, p_expected_fingerprint text,
  p_source_url text, p_source_title text, p_source_language text,
  p_quote_excerpts text[], p_connection_basis text default null
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select api_private.submit_personality_manual_receipt($1, $2, $3, $4, $5, $6, $7, $8);
$function$;

revoke all on function api_private.personality_manual_receipt_staff()
  from public, anon, authenticated, service_role;
revoke all on function api_private.personality_manual_receipt_snapshot(uuid,text,boolean)
  from public, anon, authenticated, service_role;
revoke all on function api_private.personality_manual_receipt_url(text)
  from public, anon, authenticated, service_role;

revoke all on function api_private.get_personality_manual_receipts(uuid,text),
  public.get_personality_manual_receipts(uuid,text),
  api_private.submit_personality_manual_receipt(uuid,text,text,text,text,text,text[],text),
  public.submit_personality_manual_receipt(uuid,text,text,text,text,text,text[],text)
  from public, anon, authenticated, service_role;
grant execute on function api_private.get_personality_manual_receipts(uuid,text),
  public.get_personality_manual_receipts(uuid,text),
  api_private.submit_personality_manual_receipt(uuid,text,text,text,text,text,text[],text),
  public.submit_personality_manual_receipt(uuid,text,text,text,text,text,text[],text)
  to authenticated;
