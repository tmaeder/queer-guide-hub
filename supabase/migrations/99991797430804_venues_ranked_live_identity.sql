-- 99991797430804_venues_ranked_live_identity
--
-- TODO: why this migration exists.

-- Ranked browse omitted archive state in its count, shortcuts and candidate set.
-- Source-confirmed nonvenues must disappear from this reader as well as direct queries.
-- Selective name/description/address searches previously scanned 121k rows (~9.2s),
-- exceeding the anonymous API's 3s deadline even for one community-centre match.
set local lock_timeout='5s';
set local statement_timeout='180s';

-- functiondef-assert-ok: preserve the live ranking/security body and its comments;
-- replace exactly four eligibility anchors, then verify a comment-stripped body.
do $patch$
declare
 signature regprocedure := 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure;
 definition text := pg_get_functiondef(signature);
 anchor text := 'v.data_source is distinct from ''refuge-restrooms''';
 replacement text := 'v.review_status is distinct from ''archived'' and v.data_source is distinct from ''refuge-restrooms''';
begin
 if (length(definition)-length(replace(definition,replacement,'')))/length(replacement)=4 then
  return;
 end if;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>4
  or position('v.review_status' in definition)>0 then
  raise exception 'Ranked venue eligibility changed; review live definition before patching';
 end if;
 execute replace(definition,anchor,replacement);
end $patch$;

-- Optional filters need their actual values to eliminate unused wide columns
-- and choose selective indexes instead of a pooled generic full-catalog plan.
alter function api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)
 set plan_cache_mode='force_custom_plan';

create index if not exists venues_public_live_rank_inputs_idx on public.venues(id)
 include(created_at,is_featured,verified,safety_gated)
 where duplicate_of_id is null and closed_at is null
  and review_status is distinct from 'archived'
  and data_source is distinct from 'refuge-restrooms';

create index if not exists venues_public_live_search_idx on public.venues using gin(
 name extensions.gin_trgm_ops,
 (coalesce(description,'')) extensions.gin_trgm_ops,
 (coalesce(address,'')) extensions.gin_trgm_ops)
 where duplicate_of_id is null and closed_at is null
  and review_status is distinct from 'archived'
  and data_source is distinct from 'refuge-restrooms';

do $verify$
declare
 definition text := regexp_replace(
  pg_get_functiondef('api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 predicate text := 'v.review_status is distinct from ''archived'' and v.data_source is distinct from ''refuge-restrooms''';
begin
 if (length(definition)-length(replace(definition,predicate,'')))/length(predicate)<>4 then
  raise exception 'Ranked count, shortcuts and candidates must all exclude archives';
 end if;
end $verify$;
