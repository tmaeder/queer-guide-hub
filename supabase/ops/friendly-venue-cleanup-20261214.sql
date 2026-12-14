begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
create temporary table excluded_friendly_venues on commit drop as
select id from public.venues
where data_source='tomtom' and (
 (lower(btrim(name))='friendly grocer' and country='AU' and website_domain='friendlygrocer.com.au')
 or (lower(btrim(name))='the friendly thai' and country='CA' and city='Toronto')
);
create temporary table excluded_friendly_pairs on commit drop as
select id from public.dedup_review_queue where entity_type='venue'
and (keep_id in (select id from excluded_friendly_venues) or drop_id in (select id from excluded_friendly_venues));
insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
select 'venue',v.id,'friendly_brand_irrelevant_tomtom_match',to_jsonb(v),
jsonb_build_object('review_status','archived','reason','TomTom fuzzy query LGBTQ friendly matched Friendly Friendly venue / The Friendly Thai branding; no LGBTQ venue evidence. Owner requested removal.')
from public.venues v join excluded_friendly_venues x using(id)
where v.review_status is distinct from 'archived';
update public.venues v set review_status='archived',seo_indexable=false,
needs_attention=false,lgbti_relevance_score=0,classified_at=now(),
enrichment_status=coalesce(enrichment_status,'{}'::jsonb)||jsonb_build_object(
'relevance_review',jsonb_build_object('status','excluded','reason','Generic business; friendly brand name and search query are not LGBTQ evidence','source','owner_report_20261214','reviewed_at',now()))
where v.id in (select id from excluded_friendly_venues) and v.review_status is distinct from 'archived';
update public.ingestion_staging set disposition='rejected',review_status='rejected',
ai_validation_status='rejected',reviewed_at=now(),
review_notes=concat_ws(E'\n',nullif(review_notes,''),'Owner audit 2026-12-14: Friendly brand name; irrelevant TomTom fuzzy search match. Canonical venue archived.'),
updated_at=now()
where target_table='venues' and target_record_id in (select id from excluded_friendly_venues)
and disposition is distinct from 'rejected';
update public.dedup_review_queue set status='superseded',reviewed_at=now(),
reviewer_note=concat_ws(E'\n',nullif(reviewer_note,''),'Owner audit 2026-12-14: irrelevant business venues archived; branch pairs require no merge review.')
where id in (select id from excluded_friendly_pairs) and status='open';
update public.admin_review_cases c set active=false,updated_at=now()
where active and (
  (c.review_queue_type='dedup-review' and c.item->>'id' in (select id::text from excluded_friendly_pairs))
  or (c.item->>'entity_table'='venues' and c.item->>'entity_id' in (select id::text from excluded_friendly_venues)));
delete from public.admin_review_queue_top where queue_type='dedup-review' and id in (select id from excluded_friendly_pairs);
delete from api_private.review_inbox_source_top where queue_type='dedup-review' and id in (select id from excluded_friendly_pairs);
do $verify$ begin
 if exists(select 1 from public.venues where id in (select id from excluded_friendly_venues)
  and (review_status is distinct from 'archived' or seo_indexable or needs_attention)) then
  raise exception 'Friendly venue archive incomplete'; end if;
 if exists(select 1 from public.dedup_review_queue where id in (select id from excluded_friendly_pairs) and status='open') then
  raise exception 'Friendly venue duplicate reviews still open'; end if;
 if exists(select 1 from public.admin_review_cases where active and review_queue_type='dedup-review'
  and item->>'id' in (select id::text from excluded_friendly_pairs)) then
  raise exception 'Friendly venue review cases still active'; end if;
end $verify$;
select (select count(*) from excluded_friendly_venues) venues_archived,
 (select count(*) from excluded_friendly_pairs) duplicate_pairs_cleared,
 (select count(*) from public.ingestion_staging where target_table='venues'
 and target_record_id in (select id from excluded_friendly_venues) and disposition='rejected') staging_rejected;
commit;
