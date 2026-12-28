-- Marketplace: a similar title is not the same product.
--
-- find_marketplace_duplicate_candidates scores two titles of one shop at
-- 0.6 + 0.4 * trigram similarity, and pipeline-deduplicate merges from 0.92, so
-- 80% similar titles were enough. Shops name their catalogue by pattern: "GYM
-- Limited Edition Sport Jockstrap Navy" was filed as a duplicate of "... Army",
-- "Custom Text ... Cherrykitten" of "Custom Photo ... Cherrykitten".
--
-- Measured on 2026-12-28:
--   * ~1,090 approved rows waited forever as the duplicate of another product.
--     marketplace-relevance skips duplicates and the stall job only accepts an
--     identical source_entity_id.
--   * Rows that already had a positive verdict were committed anyway, and commit
--     writes title, price and link onto the matched listing: 700 commits on 473
--     listings in 30 days, 288 of which changed the listing's title.
--
-- The rule lives here once and the edge function asks for it:
--   same      same source id, or the same product page (shops also re-issue ids
--             for an unchanged page: 605 waiting rows)
--   distinct  same shop, other source id, other page, other title
--   unknown   anything else; the existing rules decide
--
-- Same shop, same title, other page (about 430 waiting rows: book editions,
-- variants, re-created pages) stays 'unknown' on purpose. The nightly sweep
-- merges such listings, so splitting them here would be undone the next night.
set local lock_timeout = '5s';

-- Product page key: no scheme, www, query, fragment or trailing slash. Shopify
-- serves one product under /products/x, /en-ch/products/x and
-- /collections/y/products/x; ?variant= picks a size of the same product.
create or replace function api_private.marketplace_url_key(p_url text)
returns text language sql immutable parallel safe set search_path = '' as $fn$
  select nullif(regexp_replace(
    regexp_replace(rtrim(regexp_replace(lower(btrim(p_url)), '[?#].*$', ''), '/'), '^https?://(www\.)?', ''),
    '^([^/]+)/(?:[a-z]{2}(?:-[a-z]{2})?/)?(?:collections/[^/]+/)?products/([^/]+)$', '\1/products/\2'), '')
$fn$;

create or replace function api_private.marketplace_product_verdict(
  a_source text, a_id text, a_url text, a_title text,
  b_source text, b_id text, b_url text, b_title text)
returns text language sql immutable parallel safe set search_path = '' as $fn$
  with k as (select api_private.marketplace_url_key(a_url) au, api_private.marketplace_url_key(b_url) bu,
                    nullif(public.dedup_despace(a_title), '') at, nullif(public.dedup_despace(b_title), '') bt)
  select case
    when a_source = b_source and a_id = b_id then 'same'
    -- A bare host is a shop front, not a product page.
    when au = bu and position('/' in au) > 0 then 'same'
    when (a_source = b_source or split_part(au, '/', 1) = split_part(bu, '/', 1))
     and a_id is not null and b_id is not null and au is not null and bu is not null
     and au <> bu and at <> bt then 'distinct'
    else 'unknown' end
  from k
$fn$;

create or replace function api_private.marketplace_staging_verdict(s public.ingestion_staging, p_listing_id uuid)
returns text language sql stable set search_path = '' as $fn$
  select coalesce((
    select api_private.marketplace_product_verdict(
      coalesce(s.source_name, s.source_type), s.source_entity_id,
      coalesce(nullif(s.normalized_data#>>'{metadata,merchant_deep_link}', ''),
               nullif(s.normalized_data#>>'{metadata,product_url}', ''), s.normalized_data#>>'{urls,0}'),
      coalesce(nullif(s.normalized_data->>'name', ''), s.normalized_data->>'title'),
      l.source_type, l.source_entity_id, l.external_url, l.title)
    from public.marketplace_listings l where l.id = p_listing_id), 'unknown')
$fn$;

-- What pipeline-deduplicate asks about the candidates it found.
create or replace function public.marketplace_match_verdicts(p_staging_id uuid, p_listing_ids uuid[])
returns table(listing_id uuid, verdict text)
language sql stable security definer set search_path = '' as $fn$
  select x.id, api_private.marketplace_staging_verdict(s, x.id)
    from public.ingestion_staging s cross join unnest(p_listing_ids[1:50]) x(id)
   where s.id = p_staging_id and s.target_table = 'marketplace_listings'
$fn$;

-- The listing a commit may write to. A match that is another product is dropped,
-- so commit looks the row up by its own source id and otherwise adds a listing.
-- A person who approved a merge candidate has decided the question.
create or replace function api_private.marketplace_commit_match(p_staging_id uuid)
returns uuid language sql stable security definer set search_path = '' as $fn$
  select case when api_private.marketplace_staging_verdict(s, s.dedup_match_id) = 'distinct'
     and not (s.dedup_status = 'merge_candidate' and exists (
       select 1 from public.admin_review_decisions d where d.queue_key = 'staging' and d.item_id = s.id
          and d.actor_kind = 'staff' and d.decision = 'approve'))
    then null else s.dedup_match_id end
  from public.ingestion_staging s where s.id = p_staging_id
$fn$;

revoke all on function api_private.marketplace_url_key(text),
  api_private.marketplace_product_verdict(text,text,text,text,text,text,text,text),
  api_private.marketplace_staging_verdict(public.ingestion_staging,uuid),
  api_private.marketplace_commit_match(uuid),
  public.marketplace_match_verdicts(uuid,uuid[]) from public, anon, authenticated;
grant execute on function api_private.marketplace_commit_match(uuid),
  public.marketplace_match_verdicts(uuid,uuid[]) to service_role;

-- Patch the live bodies; every anchor must occur exactly once.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $p$
declare v_def text := pg_get_functiondef(p_fn);
begin
  -- functiondef-assert-ok: idempotence and exactly-once anchor counts on code lines
  if position(p_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then
    raise exception '%: anchor not found exactly once: %', p_fn, left(p_old, 60);
  end if;
  execute replace(v_def, p_old, p_new);
end $p$;

select pg_temp.patch_fn(f, 'v_existing_id := v_row.dedup_match_id;',
                           'v_existing_id := api_private.marketplace_commit_match(v_row.id);')
from unnest(array['public.commit_marketplace_staging_batch(integer,uuid)',
                  'public.commit_marketplace_staging_item(uuid,text)']::regprocedure[]) f;

-- The stall job learns three things.
--   staff_approved  a person approved the row, but commit waits for a relevance
--                   verdict nobody is allowed to write any more. Their approval
--                   is that verdict.
--   separate        filed under another product: becomes a product of its own and
--                   takes the normal route, relevance check included.
--   inherit/retire  now also for a re-fetch whose page is the same and whose
--                   source id changed.
select pg_temp.patch_fn('api_private.marketplace_stall_group(public.ingestion_staging)',
$a$    when exists (select 1 from public.admin_review_decisions d
                 where d.queue_key = 'staging' and d.item_id = s.id and d.actor_kind = 'staff') then null$a$,
$b$    when exists (select 1 from public.admin_review_decisions d
                 where d.queue_key = 'staging' and d.item_id = s.id and d.actor_kind = 'staff') then
      case when s.review_status = 'approved' and s.dedup_status in ('unique','duplicate','merge_candidate')
            and coalesce(s.classification_result->'lgbti_relevant', 'null'::jsonb) <> 'true'::jsonb
            and (select d.decision from public.admin_review_decisions d
                  where d.queue_key = 'staging' and d.item_id = s.id and d.actor_kind = 'staff'
                  order by d.decided_at desc limit 1) = 'approve' then 'staff_approved' end
    when s.dedup_status in ('duplicate','merge_candidate') and s.dedup_match_id is not null
      and api_private.marketplace_staging_verdict(s, s.dedup_match_id) = 'distinct' then 'separate'$b$);

select pg_temp.patch_fn('api_private.marketplace_stall_group(public.ingestion_staging)',
$a$        where l.id = s.dedup_match_id and l.source_type = s.source_type and l.source_entity_id = s.source_entity_id)
    when$a$,
$b$        where l.id = s.dedup_match_id and api_private.marketplace_staging_verdict(s, l.id) = 'same')
    when$b$);

select pg_temp.patch_fn('api_private.marketplace_stall_group(public.ingestion_staging)',
$a$where l.id = s.dedup_match_id and l.source_type = s.source_type and l.source_entity_id = s.source_entity_id
                    and l.status = 'active'$a$,
$b$where l.id = s.dedup_match_id and api_private.marketplace_staging_verdict(s, l.id) = 'same'
                    and l.status = 'active'$b$);

select pg_temp.patch_fn('api_private.resolve_marketplace_staging_stalls(integer,boolean)',
$a$                            'classification_result', s.classification_result)$a$,
$b$                            'classification_result', s.classification_result, 'dedup_status', s.dedup_status,
                            'dedup_match_id', s.dedup_match_id, 'dedup_match_score', s.dedup_match_score)$b$);

select pg_temp.patch_fn('api_private.resolve_marketplace_staging_stalls(integer,boolean)',
$a$  update public.ingestion_staging s set
    disposition = 'rejected',$a$,
$b$  update public.ingestion_staging s set
    classification_result = coalesce(s.classification_result, '{}'::jsonb) || jsonb_build_object(
      'lgbti_relevant', true, 'lgbti_relevance_score', 0.75,
      'resolved_by', 'marketplace_staging_stall_resolution:staff_approved', 'resolved_at', now()),
    ai_confidence_score = 0.75, error_message = null, updated_at = now()
  from _mss m where m.id = s.id and m.grp = 'staff_approved';

  update public.ingestion_staging s set
    dedup_status = 'unique', dedup_match_id = null, dedup_match_score = null, updated_at = now()
  from _mss m where m.id = s.id and m.grp = 'separate';

  -- The queue is first come, first served by the date a row first entered it.
  -- These entered it weeks ago and must not hold up what waits now.
  update api_private.ingestion_domain_queue q set enqueued_at = now()
    from _mss m where m.id = q.staging_id and m.grp = 'separate' and q.lease_expires_at is null;

  update public.ingestion_staging s set
    disposition = 'rejected',$b$);

select pg_temp.patch_fn('api_private.resolve_marketplace_staging_stalls(integer,boolean)',
$a$case when m.grp in ('inherit','legacy_true','reclassified') then 'approved' else 'rejected' end$a$,
$b$case when m.grp in ('inherit','legacy_true','reclassified','staff_approved') then 'approved'
              when m.grp = 'separate' then 'pending' else 'rejected' end$b$);

select pg_temp.patch_fn('api_private.resolve_marketplace_staging_stalls(integer,boolean)',
$a$from _mss where grp in ('inherit','legacy_true','reclassified');$a$,
$b$from _mss where grp in ('inherit','legacy_true','reclassified','staff_approved');$b$);

do $verify$
declare
  v text;
  s public.ingestion_staging;
  f text := 'fetchshop'; h text := 'https://fetchshop.co.uk/products/';
begin
  if api_private.marketplace_product_verdict(f,'1',h||'jock-navy','GYM Jockstrap Navy', f,'2',h||'jock-army','GYM Jockstrap Army') <> 'distinct'
    then raise exception 'P1: another colour must be another product'; end if;
  if api_private.marketplace_product_verdict('ag','1','https://www.automicgold.com/products/ring','Ring', 'ag','2','https://automicgold.com/products/ring/?variant=3','Ring 2') <> 'same'
    then raise exception 'P2: one page is one product'; end if;
  if api_private.marketplace_product_verdict('np','1','https://store.x.com/en-ch/products/cap','Cap', 'np','2','https://store.x.com/collections/hats/products/cap','Cap!') <> 'same'
    then raise exception 'P3: locale and collection paths are one page'; end if;
  if api_private.marketplace_product_verdict('q','1','https://q.co.uk/products/antiquity-1','Antiquity', 'q','2','https://q.co.uk/products/antiquity','Antiquity') <> 'unknown'
    then raise exception 'P4: same title on another page stays undecided'; end if;
  if api_private.marketplace_product_verdict('a','1','https://a.com/products/x','X one', 'b','2','https://b.com/products/y','X two') <> 'unknown'
    then raise exception 'P5: two shops are not judged here'; end if;
  if api_private.marketplace_product_verdict('a','1','https://a.com/','X one', 'a','2','https://www.a.com','X two') <> 'unknown'
    then raise exception 'P6: a shop front is not a product page'; end if;
  -- A row without any listing or decision still resolves to no group.
  s := jsonb_populate_record(null::public.ingestion_staging, jsonb_build_object('id', gen_random_uuid(),
    'target_table','marketplace_listings','disposition','pending','ai_validation_status','approved',
    'review_status','approved','dedup_status','duplicate','dedup_match_id', gen_random_uuid()));
  v := api_private.marketplace_stall_group(s);
  if v is not null then raise exception 'P7: a missing listing must not resolve (%)', v; end if;
  if has_function_privilege('anon','public.marketplace_match_verdicts(uuid,uuid[])','execute')
    or has_function_privilege('authenticated','public.marketplace_match_verdicts(uuid,uuid[])','execute')
    or not has_function_privilege('service_role','public.marketplace_match_verdicts(uuid,uuid[])','execute')
    or not has_function_privilege('service_role','api_private.marketplace_commit_match(uuid)','execute')
    then raise exception 'P8: grants'; end if;
end $verify$;
notify pgrst, 'reload schema';
