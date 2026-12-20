-- Only queue brands with an ownership claim the review form can preselect.
set local lock_timeout = '5s';
select pg_advisory_xact_lock(hashtext('admin_review_worklist'));

create or replace view public.admin_review_src_brand_ownership with(security_invoker=true) as
 select (s.id)::uuid as id,
 ('brand-ownership')::text as queue_type,
 ('marketplace_brands')::text as content_type,
 (s.display_name)::text as title,
 ('Verify ownership claims before publication')::text as subtitle,
 ('pending')::text as status,
 (null)::numeric as confidence_score,
 (s.created_at)::timestamptz as created_at,
 ('brand-ownership')::text as source,
 (s.id)::uuid as entity_id,
 ('marketplace_brands')::text as entity_table,
 (false)::boolean as has_diff,
 (null)::uuid as reporter_id,
 ((jsonb_build_object('suggested_tags',s.suggested_tags,'evidence',s.evidence,'sample_url',s.sample_url,'product_count',s.product_count,'detection_source',s.detection_source))||jsonb_build_object('workflow','brand-ownership'))::jsonb as meta,
 (null)::text as flag_type,
 ('{}'::jsonb)::jsonb as risk_flags
 from public.marketplace_brands s
 where s.ownership_review_status in ('pending','needs_review')
   and s.suggested_tags && array[
     'queer_owned', 'trans_owned', 'bipoc_owned', 'women_owned', 'disabled_owned', 'nonprofit'
   ]::text[];

-- Retire cached standalone cases that are no longer eligible. Brand data is untouched.
update public.admin_review_cases c
set active = false, updated_at = now()
where c.active
  and c.source_keys = array['brand-ownership']::text[]
  and c.item->>'queue_type' = 'brand-ownership'
  and not exists (
    select 1 from public.admin_review_src_brand_ownership s
    where s.id = (c.item->>'id')::uuid
  );

insert into api_private.review_inbox_dirty(source_key, transaction_id)
values ('brand-ownership', pg_current_xact_id())
on conflict do nothing;
