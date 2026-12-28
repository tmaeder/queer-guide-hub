-- Marketplace: undo listings that show another product.
--
-- Until 99991798463492, commit wrote a product with a similar title over the
-- listing it was matched to. Measured on 2026-12-28: ~990 active listings carry
-- the title, price and link of another product of the same shop beside their own
-- address, pictures and description ("Femme Princess ..." with the picture of
-- "Asexual Princess ..."), and ~1,730 products that passed relevance have no
-- listing of their own.
--
-- Both sides are still on record: marketplace_listing_sources keeps the original
-- product of each listing, ingestion_staging the one that was written over it.
--   prepare  lists the cases once, no writes to listings
--   run      restores title, link and price of a batch of listings and commits
--            the displaced products through the normal commit function
-- Neither runs by itself. The link checker verifies restored listings first,
-- because it starts with rows that were never checked.
set local lock_timeout = '5s';

create table if not exists api_private.marketplace_overwrite_repairs (
  listing_id uuid not null,
  kind text not null check (kind in ('restore', 'displaced')),
  staging_id uuid not null default '00000000-0000-0000-0000-000000000000',
  title text, external_url text, price numeric,
  overwritten_title text,
  done_at timestamptz,
  result text,
  primary key (listing_id, kind, staging_id)
);
alter table api_private.marketplace_overwrite_repairs enable row level security;
revoke all on api_private.marketplace_overwrite_repairs from public, anon, authenticated;

create or replace function api_private.prepare_marketplace_overwrite_repairs()
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  if exists (select 1 from api_private.marketplace_overwrite_repairs) then
    return jsonb_build_object('skipped', 'already_prepared');
  end if;
  create temp table _mor_all on commit drop as
  with c as materialized (
    select s.id staging_id, s.target_record_id listing_id, coalesce(s.source_name, s.source_type) src,
           s.source_entity_id eid, s.processed_at,
           coalesce(nullif(s.normalized_data->>'name', ''), s.normalized_data->>'title') title,
           coalesce(nullif(s.normalized_data#>>'{metadata,merchant_deep_link}', ''),
                    nullif(s.normalized_data#>>'{metadata,product_url}', ''), s.normalized_data#>>'{urls,0}') url
      from public.ingestion_staging s
     where s.target_table = 'marketplace_listings' and s.disposition = 'committed'
       and s.dedup_status in ('duplicate', 'merge_candidate') and s.dedup_match_id = s.target_record_id
       and s.classification_result @> '{"lgbti_relevant":true}'::jsonb)
  select c.*, l.title shown_title, l.external_url shown_url, ms.source_url own_url,
         coalesce(ms.raw->>'title', ms.raw->>'name') own_title,
         coalesce(ms.raw#>>'{variants,0,price}', ms.raw#>>'{variants,nodes,0,price,amount}') own_price
    from c join public.marketplace_listings l on l.id = c.listing_id
    join public.marketplace_listing_sources ms on ms.source_slug = l.source_type and ms.source_entity_id = l.source_entity_id
   where l.source_type = c.src and l.source_entity_id <> c.eid
     and l.status = 'active' and l.duplicate_of_id is null
     and api_private.marketplace_product_verdict(c.src, c.eid, c.url, c.title,
           l.source_type, l.source_entity_id, ms.source_url, coalesce(ms.raw->>'title', ms.raw->>'name')) = 'distinct';

  -- Only where the listing shows exactly what one of these commits wrote. A
  -- listing somebody edited since, or that recovered on its own, is left alone.
  insert into api_private.marketplace_overwrite_repairs(listing_id, kind, title, external_url, price, overwritten_title)
  select distinct on (a.listing_id) a.listing_id, 'restore', a.own_title, a.own_url,
         case when a.own_price ~ '^[0-9]+(\.[0-9]+)?$' then a.own_price::numeric end, a.shown_title
    from _mor_all a
   where a.shown_title = a.title
     and api_private.marketplace_url_key(a.shown_url) = api_private.marketplace_url_key(a.url)
   order by a.listing_id, a.processed_at desc;

  insert into api_private.marketplace_overwrite_repairs(listing_id, kind, staging_id, title, external_url)
  select distinct on (a.src, a.eid) a.listing_id, 'displaced', a.staging_id, a.title, a.url
    from _mor_all a
   where not exists (select 1 from public.marketplace_listings o where o.source_type = a.src and o.source_entity_id = a.eid)
   order by a.src, a.eid, a.processed_at desc;

  return (select jsonb_object_agg(kind, n) from
    (select kind, count(*) n from api_private.marketplace_overwrite_repairs group by kind) x);
end $fn$;

create or replace function api_private.run_marketplace_overwrite_repairs(p_listings integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_listings uuid[]; v_rows uuid[]; v_restored int; v_actions jsonb := '{}'; v_left int;
begin
  if p_listings is null or p_listings not between 1 and 100 then raise exception 'Invalid batch'; end if;
  if not pg_try_advisory_xact_lock(hashtext('marketplace_overwrite_repairs')) then
    return jsonb_build_object('skipped', 'already_running');
  end if;
  perform set_config('app.actor', 'migration:marketplace_overwrite_repair', true);

  select array_agg(listing_id) into v_listings from (
    select distinct r.listing_id from api_private.marketplace_overwrite_repairs r
     where r.done_at is null order by r.listing_id limit p_listings) x;
  if v_listings is null then return jsonb_build_object('left', 0); end if;
  -- Wait for no one: a listing another job holds is taken by a later batch.
  select array_agg(id) into v_listings from (
    select l.id from public.marketplace_listings l where l.id = any(v_listings) order by l.id for update skip locked) x;
  if v_listings is null then return jsonb_build_object('skipped', 'locked'); end if;

  update public.marketplace_listings l set
    title = r.title, external_url = r.external_url, price = coalesce(r.price, l.price),
    link_health = 'unchecked', link_checked_at = null, updated_at = now()
  from api_private.marketplace_overwrite_repairs r
  where r.listing_id = l.id and r.kind = 'restore' and r.done_at is null
    and l.id = any(v_listings) and l.title = r.overwritten_title and l.duplicate_of_id is null;
  get diagnostics v_restored = row_count;

  -- The displaced products take the normal commit. Without a match they are
  -- looked up by their own source id, so each gets one listing of its own.
  perform set_config('app.ingestion_defer_dispatch', 'on', true);
  update public.ingestion_staging s set
    disposition = 'pending', dedup_status = 'unique', dedup_match_id = null, dedup_match_score = null,
    target_record_id = null, review_status = 'approved', payload_hash = null, updated_at = now()
  from api_private.marketplace_overwrite_repairs r
  where r.staging_id = s.id and r.kind = 'displaced' and r.done_at is null and r.listing_id = any(v_listings)
    and s.disposition = 'committed';
  select array_agg(r.staging_id) into v_rows from api_private.marketplace_overwrite_repairs r
   where r.kind = 'displaced' and r.done_at is null and r.listing_id = any(v_listings);
  if v_rows is not null then
    perform set_config('app.ingestion_staging_ids', v_rows::text, true);
    with done as materialized (select * from public.commit_marketplace_staging_batch(cardinality(v_rows), null)),
    mark as (update api_private.marketplace_overwrite_repairs r set done_at = now(), result = d.action
               from done d where r.kind = 'displaced' and r.staging_id = d.staging_id returning d.action)
    select coalesce(jsonb_object_agg(action, n), '{}') into v_actions from (select action, count(*) n from mark group by action) x;
    perform set_config('app.ingestion_staging_ids', '', true);
  end if;
  perform set_config('app.ingestion_defer_dispatch', '', true);

  update api_private.marketplace_overwrite_repairs r set done_at = now(),
    result = case when r.kind = 'displaced' then 'not_committed'
                  when exists (select 1 from public.marketplace_listings l where l.id = r.listing_id and l.title = r.title)
                  then 'restored' else 'changed_since' end
   where r.done_at is null and r.listing_id = any(v_listings);
  select count(distinct listing_id) into v_left from api_private.marketplace_overwrite_repairs where done_at is null;
  return jsonb_build_object('restored', v_restored, 'displaced', v_actions, 'left', v_left);
end $fn$;

revoke all on function api_private.prepare_marketplace_overwrite_repairs(),
  api_private.run_marketplace_overwrite_repairs(integer) from public, anon, authenticated;
