-- Bound per-proposal backoff lookups; old timeout-recovery index has another reason.
set local lock_timeout='5s';
set local statement_timeout='20s';
create index admin_review_repairs_translation_autoapply_idx
 on public.admin_review_repairs(entity_id,created_at desc)
 where entity_type='ai_suggestion' and reason='translation_autoapply_attempt:v1';
