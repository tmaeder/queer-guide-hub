-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
create or replace function api_private.review_tag_visibility_hold_flags(p_item jsonb,p_members jsonb)
returns jsonb language sql immutable parallel safe set search_path='' as $flags$
 select coalesce(jsonb_object_agg(f.key,f.value),'{}'::jsonb)
 from jsonb_each(
  case when jsonb_typeof(p_item->'meta')='object' then p_item->'meta' else '{}'::jsonb end ||
  case when jsonb_typeof(p_members->0->'meta')='object' then p_members->0->'meta' else '{}'::jsonb end ||
  case when jsonb_typeof(p_item->'risk_flags')='object' then (p_item->'risk_flags')-'requires_confirm' else '{}'::jsonb end ||
  case when jsonb_typeof(p_members->0->'risk_flags')='object' then (p_members->0->'risk_flags')-'requires_confirm' else '{}'::jsonb end
 ) f where f.key=any(array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','hard_blocker']);
$flags$;
revoke all on function api_private.review_tag_visibility_hold_flags(jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.review_tag_visibility_hold_flags(jsonb,jsonb) to service_role;

