-- Send doubtful content-rating floors to human review.
--
-- The tag engine raises a product's rating through content_rating_floor (since
-- 99991798371855) whenever its department classifier proposes a stricter
-- department. That classifier misfires on single words: a memoir titled "...Brief
-- Life" became Underwear (suggestive), "Muzzle Up Athletic Short" became Pup Play
-- (explicit), a body lotion and a toy cleaner were raised, a slide sandal became
-- suggestive. Measured 2026-12-28: 389 floors, most of them above the computed
-- rating; a hand-read sample of the doubtful ones was roughly half right, half wrong.
--
-- A floor is DOUBTFUL when it is above the computed rating and the product's own
-- department (v4 taxonomy or a human review) does not support it:
--   bdsm_fetish, intimacy   support any rating
--   underwear, swimwear     support up to suggestive
--   every other department  supports no raise
-- Lowering a rating is a safety decision, so nothing is lowered here: each doubtful
-- floor becomes an open review row proposing to REMOVE it. Approve -> floor cleared,
-- the product falls back to its computed rating. Reject -> floor kept.
--
-- Two safeguards first:
--   1. run_marketplace_review_autotriage read every open marketplace review row as a
--      subcategory proposal (it never checked `field`). On a floor row it would set
--      the product's subcategory to NULL and mark the row approved. It now only
--      touches field = 'subcategory'.
--   2. The new review field is registered batchable = false, so neither
--      approve_entity_review_batch nor run_review_queue_autoapprove can decide it.

-- 1. Autotriage: subcategory rows only (string patch of the live body; both CTEs).
do $patch$
declare
  v_def text := pg_get_functiondef('public.run_marketplace_review_autotriage(integer,boolean)'::regprocedure);
  v_old text := 'WHERE q.status=''open''';
  v_new text := 'WHERE q.status=''open'' AND q.field=''subcategory''';
  v_n int;
begin
  if position(v_new in v_def) > 0 then return; end if;
  v_n := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  if v_n <> 2 then
    raise exception 'autotriage: expected 2 "%", found %', v_old, v_n;
  end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;

-- 2. The review field.
insert into public.review_field_registry
  (entity_type, field, label, target_table, target_column, value_key, apply_mode, apply_args, batchable, risk_gate, active)
values
  ('marketplace', 'content_rating_floor', 'Content rating floor', 'marketplace_listings', 'content_rating_floor',
   'content_rating_floor', 'text', '{}'::jsonb, false, null, true)
on conflict (entity_type, field) do nothing;

-- 3. Queue the doubtful floors.
insert into public.marketplace_review_queue (listing_id, field, proposed_value, citations, confidence, model, status)
select f.id, 'content_rating_floor',
       jsonb_build_object(
         'content_rating_floor', null,
         'current_rating', f.content_rating,
         'computed_rating', f.base,
         'department', f.department,
         'rationale', format('Remove the rating floor: %s is raised to %s by the tag engine, but its department (%s) does not support that. Approve to fall back to %s; reject to keep %s.',
                             left(f.title, 80), f.content_rating, coalesce(f.department, 'none'), f.base, f.content_rating)),
       '[]'::jsonb, 0.5, 'floor-audit', 'open'
from (
  select l.id, l.title, l.department, l.content_rating,
         public.marketplace_content_rating(l.subcategory, l.title, l.description) as base
  from public.marketplace_listings l
  where l.content_rating_floor is not null
    and l.duplicate_of_id is null
) f
where array_position(array['sfw','suggestive','adult','explicit'], f.content_rating)
    > array_position(array['sfw','suggestive','adult','explicit'], f.base)
  and not (coalesce(f.department, '') in ('bdsm_fetish', 'intimacy'))
  and not (coalesce(f.department, '') in ('underwear', 'swimwear') and f.content_rating = 'suggestive')
  and not exists (select 1 from public.marketplace_review_queue q
                   where q.listing_id = f.id and q.field = 'content_rating_floor' and q.status = 'open');

do $verify$
declare v_def text; v_n int;
begin
  v_def := pg_get_functiondef('public.run_marketplace_review_autotriage(integer,boolean)'::regprocedure);
  if (length(v_def) - length(replace(v_def, 'AND q.field=''subcategory''', ''))) / length('AND q.field=''subcategory''') <> 2 then
    raise exception 'autotriage is not restricted to subcategory rows';
  end if;
  if not exists (select 1 from public.review_field_registry
                  where entity_type = 'marketplace' and field = 'content_rating_floor' and not batchable and active) then
    raise exception 'content_rating_floor review field missing or batchable';
  end if;
  select count(*) into v_n from public.marketplace_review_queue where field = 'content_rating_floor' and status = 'open';
  raise notice '% rating floors queued for review', v_n;
end
$verify$;
