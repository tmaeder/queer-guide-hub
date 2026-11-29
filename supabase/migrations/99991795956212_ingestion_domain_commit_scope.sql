-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795956212 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Optional per-transaction cohort bounds narrow existing native commit gates.

CREATE OR REPLACE FUNCTION public.commit_venue_staging_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(staging_id uuid, venue_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  r RECORD;
  res RECORD;
BEGIN
  FOR r IN
    SELECT id FROM public.ingestion_staging
    WHERE target_table = 'venues'
       AND (nullif(current_setting('app.ingestion_staging_ids',true),'') IS NULL OR id=ANY(nullif(current_setting('app.ingestion_staging_ids',true),'')::uuid[]))
      AND disposition IN ('pending','approved')
      AND ai_validation_status = 'approved'
      AND (dedup_status IN ('unique','duplicate','merge_candidate') OR dedup_status IS NULL)
      AND (review_status IN ('auto','approved') OR review_status IS NULL)
    ORDER BY created_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      SELECT * INTO res FROM public.commit_venue_staging_item(r.id, 'batch');
      staging_id := r.id; venue_id := res.venue_id; action := res.action;
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.ingestion_staging SET
        disposition = 'rejected',
        error_message = 'commit_fn: ' || SQLERRM,
        updated_at = now()
      WHERE id = r.id;
      INSERT INTO public.ingestion_events (staging_id, stage, new_status, actor, payload)
      VALUES (r.id, 'commit', 'rejected', 'batch', jsonb_build_object('error', SQLERRM));
    END;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.commit_event_staging_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(staging_id uuid, event_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  r RECORD;
  res RECORD;
BEGIN
  FOR r IN
    SELECT id FROM public.ingestion_staging
    WHERE target_table = 'events'
       AND (nullif(current_setting('app.ingestion_staging_ids',true),'') IS NULL OR id=ANY(nullif(current_setting('app.ingestion_staging_ids',true),'')::uuid[]))
      AND disposition IN ('pending','approved')
      AND ai_validation_status = 'approved'
      AND (dedup_status IN ('unique','duplicate','merge_candidate') OR dedup_status IS NULL)
      AND (review_status IN ('auto','approved') OR review_status IS NULL)
    ORDER BY created_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      SELECT * INTO res FROM public.commit_event_staging_item(r.id, 'batch');
      staging_id := r.id; event_id := res.event_id; action := res.action;
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.ingestion_staging SET
        disposition = 'rejected',
        error_message = 'commit_fn: ' || SQLERRM,
        updated_at = now()
      WHERE id = r.id;
      INSERT INTO public.ingestion_events (staging_id, stage, new_status, actor, payload)
      VALUES (r.id, 'commit', 'rejected', 'batch',
              jsonb_build_object('error', SQLERRM, 'target_table', 'events'));
    END;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.commit_personality_staging_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(staging_id uuid, personality_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  r   RECORD;
  res RECORD;
BEGIN
  FOR r IN
    SELECT id FROM public.ingestion_staging
    WHERE target_table = 'personalities'
       AND (nullif(current_setting('app.ingestion_staging_ids',true),'') IS NULL OR id=ANY(nullif(current_setting('app.ingestion_staging_ids',true),'')::uuid[]))
      AND disposition IN ('pending','approved')
      AND ai_validation_status = 'approved'
      AND (dedup_status IN ('unique','duplicate','merge_candidate') OR dedup_status IS NULL)
      AND (review_status IN ('auto','approved') OR review_status IS NULL)
    ORDER BY created_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      SELECT * INTO res FROM public.commit_personality_staging_item(r.id, 'batch');
      staging_id := r.id; personality_id := res.personality_id; action := res.action;
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.ingestion_staging SET
        disposition   = 'rejected',
        error_message = 'commit_fn: ' || SQLERRM,
        updated_at    = now()
      WHERE id = r.id;
      INSERT INTO public.ingestion_events (staging_id, stage, new_status, actor, payload)
      VALUES (r.id, 'commit', 'rejected', 'batch',
              jsonb_build_object('error', SQLERRM, 'target_table', 'personalities'));
    END;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.commit_news_staging_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(staging_id uuid, article_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  r          record;
  res        record;
  v_staged_q text;
begin
  for r in
    select s.id, s.enriched_data
      from public.ingestion_staging s
     where s.target_table = 'news_articles'
       AND (nullif(current_setting('app.ingestion_staging_ids',true),'') IS NULL OR s.id=ANY(nullif(current_setting('app.ingestion_staging_ids',true),'')::uuid[]))
       and s.disposition in ('pending','approved')
       and s.ai_validation_status = 'approved'
       and (s.dedup_status in ('unique','duplicate','merge_candidate') or s.dedup_status is null)
       and (s.review_status in ('auto','approved') or s.review_status is null)
       -- RULE 2, as a SELECTOR rather than a post-hoc repair: only rows whose
       -- article does not exist yet. A row that already matches a live article
       -- is not stranded — its content is published — and re-committing it can
       -- only do harm, because the item function's
       -- `coalesce(v_quality_status, quality_status)` would overwrite a live
       -- `passed` with this row's months-old `review` or `rejected`. Measured:
       -- 427 live indexable articles sit in exactly that overlap. Matching the
       -- item function's own two-key lookup (fingerprint, then url) keeps the
       -- selector and the committer agreeing about what "exists" means.
       and not exists (
         select 1 from public.news_articles a
          where a.fingerprint = public.news_compute_fingerprint(
                  nullif(btrim(coalesce(s.normalized_data->>'title',
                                        s.normalized_data->>'name', '')), ''),
                  coalesce(nullif(s.normalized_data->>'published_at','')::timestamptz,
                           nullif(s.normalized_data->'dates'->>'start','')::timestamptz,
                           nullif(s.normalized_data->'metadata'->>'published_at','')::timestamptz,
                           now()),
                  coalesce(nullif(s.normalized_data->>'source_id','')::uuid,
                           nullif(s.normalized_data->'metadata'->>'source_id','')::uuid),
                  nullif(btrim(coalesce(s.normalized_data->>'url',
                    case when jsonb_array_length(coalesce(s.normalized_data->'urls','[]'::jsonb)) > 0
                         then s.normalized_data->'urls'->>0 end,
                    s.normalized_data->'metadata'->>'url')), '')))
       and not exists (
         select 1 from public.news_articles a
          where a.url = nullif(btrim(coalesce(s.normalized_data->>'url',
                  case when jsonb_array_length(coalesce(s.normalized_data->'urls','[]'::jsonb)) > 0
                       then s.normalized_data->'urls'->>0 end,
                  s.normalized_data->'metadata'->>'url')), ''))
     order by s.created_at asc
     limit p_limit
     for update skip locked
  loop
    begin
      v_staged_q := nullif(r.enriched_data->>'quality_status', '');

      select * into res from public.commit_news_staging_item(r.id, 'batch');

      -- Rule 1: withhold anything that does not hold a passing verdict. Scoped
      -- to `inserted` because the selector guarantees this batch only ever
      -- inserts (rule 2), so an `updated` here would mean the selector and the
      -- item function disagree about what exists — in which case touching
      -- `seo_indexable` on somebody else's live article is the last thing to do.
      if res.article_id is not null and res.action = 'inserted' then
        update public.news_articles
           set seo_indexable = false
         where id = res.article_id
           and coalesce(quality_status, '') <> 'passed'
           and seo_indexable;
      end if;

      staging_id := r.id; article_id := res.article_id; action := res.action;
      return next;
    exception when others then
      update public.ingestion_staging set
        disposition   = 'rejected',
        error_message = 'commit_fn: ' || sqlerrm,
        updated_at    = now()
       where id = r.id;
      insert into public.ingestion_events (staging_id, stage, new_status, actor, payload)
      values (r.id, 'commit', 'rejected', 'batch', jsonb_build_object('error', sqlerrm));
    end;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.commit_marketplace_staging_batch(p_limit integer DEFAULT 50, p_pipeline_run_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(staging_id uuid, listing_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE v_gap_batch_before jsonb; v_gap_batch_after jsonb; v_gap_batch_donor jsonb;
  v_row          RECORD;
  v_norm         JSONB;
  v_enr          JSONB;
  v_meta         JSONB;
  v_title        TEXT;
  v_description  TEXT;
  v_category     TEXT;
  v_category_src TEXT;
  v_category_id  UUID;
  v_subcategory  TEXT;
  v_price        NUMERIC;
  v_price_type   TEXT;
  v_currency     TEXT;
  v_business     TEXT;
  v_biz_type     TEXT;
  v_email        TEXT;
  v_phone        TEXT;
  v_website      TEXT;
  v_location     TEXT;
  v_images       TEXT[];
  v_brand        TEXT;
  v_external_url TEXT;
  v_affiliate_url TEXT;
  v_merchant_dom TEXT;
  v_merchant_id  UUID;
  v_availability TEXT;
  v_in_stock     BOOLEAN;
  v_slug         TEXT;
  v_src_slug     TEXT;
  v_src_eid      TEXT;
  v_source_url   TEXT;
  v_payload      JSONB;
  v_hash         TEXT;
  v_existing_id  UUID;
  v_prev_price   NUMERIC;
  v_lock_key     BIGINT;
  v_action       TEXT;
  v_result_id    UUID;
  v_class        JSONB;
  v_relev        NUMERIC;
  v_sens         JSONB;
  v_qscore       INT;
  v_biz_type_ok  TEXT;
BEGIN
  FOR v_row IN
    SELECT s.*
      FROM public.ingestion_staging s
     WHERE s.target_table = 'marketplace_listings'
       AND (nullif(current_setting('app.ingestion_staging_ids',true),'') IS NULL OR s.id=ANY(nullif(current_setting('app.ingestion_staging_ids',true),'')::uuid[]))
       AND s.disposition = 'pending'
       AND s.ai_validation_status = 'approved'
       -- LGBTQ+ relevance gate: never commit a row the relevance classifier
       -- has not seen (it sets disposition='rejected' itself for fails).
       AND s.classification_result IS NOT NULL
       AND s.classification_result @> '{"lgbti_relevant":true}'::jsonb
       AND (s.dedup_status IN ('unique','duplicate') OR s.dedup_status IS NULL OR (s.dedup_status='merge_candidate' AND s.dedup_match_id IS NOT NULL))
       AND s.review_status IN ('auto','approved')
       AND (p_pipeline_run_id IS NULL OR s.pipeline_run_id = p_pipeline_run_id)
     ORDER BY s.created_at ASC
     LIMIT p_limit
     FOR UPDATE SKIP LOCKED
  LOOP
    BEGIN
      v_gap_batch_before:=NULL; v_gap_batch_after:=NULL; v_norm := coalesce(v_row.normalized_data, '{}'::jsonb);
      v_enr  := coalesce(v_row.enriched_data,   '{}'::jsonb);
      v_meta := coalesce(v_norm->'metadata', v_row.raw_data, '{}'::jsonb);
      v_class:= coalesce(v_row.classification_result, '{}'::jsonb);

      v_title        := nullif(btrim(coalesce(v_norm->>'name', v_norm->>'title', v_meta->>'product_name', v_meta->>'title')), '');
      v_description  := nullif(btrim(coalesce(v_norm->>'description', v_enr->>'description', v_meta->>'description')), '');

      -- Source-level category (e.g. "Bags") stored as subcategory; high-level bucket fits check constraint
      v_category_src := nullif(btrim(coalesce(v_norm->>'category', v_meta->>'category', v_meta->>'category_name')), '');
      v_subcategory  := nullif(btrim(coalesce(v_norm->>'subcategory', v_meta->>'subcategory', v_category_src)), '');
      v_biz_type     := nullif(btrim(coalesce(v_norm->>'business_type', v_meta->>'business_type')), '');
      -- Decide products vs services — default products; services only if business_type or source clearly indicates
      IF v_biz_type IS NOT NULL AND v_biz_type ILIKE '%service%' THEN
        v_category := 'services';
      ELSE
        v_category := 'products';
      END IF;

      -- Resolve category_id from marketplace_categories (case-insensitive name or slug match)
      IF v_category_src IS NOT NULL THEN
        SELECT id INTO v_category_id
          FROM public.marketplace_categories
         WHERE is_active = true
           AND (lower(name) = lower(v_category_src) OR lower(slug) = lower(regexp_replace(v_category_src, '[^a-zA-Z0-9]+', '-', 'g')))
         LIMIT 1;
      END IF;

      v_price        := nullif(coalesce(v_meta->>'price', v_norm->>'price', v_meta->>'search_price'), '')::numeric;
      v_price_type   := coalesce(nullif(btrim(coalesce(v_norm->>'price_type', v_meta->>'price_type')), ''), 'fixed');
      v_currency     := coalesce(upper(nullif(btrim(coalesce(v_norm->>'currency', v_meta->>'currency')), '')), 'USD');
      v_business     := nullif(btrim(coalesce(v_norm->>'business_name', v_meta->>'merchant_name', v_meta->>'business_name', v_meta->>'brand_name')), '');
      v_email        := nullif(btrim(coalesce((v_norm->'contacts'->>'email'), v_meta->>'contact_email', v_meta->>'email')), '');
      v_phone        := nullif(btrim(coalesce((v_norm->'contacts'->>'phone'), v_meta->>'contact_phone', v_meta->>'phone')), '');
      v_website      := nullif(btrim(coalesce((v_norm->'contacts'->>'website'), v_meta->>'merchant_url', v_meta->>'website', (v_norm->'urls'->>0))), '');
      v_location     := nullif(btrim(coalesce(v_norm->>'location', v_meta->>'location', (v_norm->'location'->>'address'))), '');
      v_brand        := nullif(btrim(coalesce(v_norm->>'brand', v_meta->>'brand', v_meta->>'brand_name')), '');
      v_external_url := nullif(btrim(coalesce(v_meta->>'merchant_deep_link', v_meta->>'product_url', (v_norm->'urls'->>0), v_website)), '');
      v_affiliate_url:= nullif(btrim(coalesce(v_meta->>'aw_deep_link', v_meta->>'affiliate_url', v_norm->>'affiliate_url')), '');
      v_in_stock     := CASE WHEN v_meta ? 'in_stock' THEN (v_meta->>'in_stock')::boolean
                             WHEN v_norm ? 'in_stock' THEN (v_norm->>'in_stock')::boolean
                             ELSE NULL END;
      v_availability := CASE WHEN v_in_stock IS TRUE THEN 'in_stock'
                             WHEN v_in_stock IS FALSE THEN 'out_of_stock'
                             ELSE coalesce(v_norm->>'availability', 'unknown') END;

      v_images := ARRAY(
        SELECT value::text
          FROM jsonb_array_elements_text(coalesce(v_norm->'images', v_enr->'images', '[]'::jsonb))
         WHERE value::text IS NOT NULL AND value::text <> ''
      );

      v_relev := nullif(v_class->>'lgbti_relevance_score', '')::numeric;
      v_sens  := coalesce(v_class->'sensitivity_flags', '[]'::jsonb);
      v_qscore:= nullif(v_row.ai_validation_result->>'quality', '')::int;

      v_src_slug := coalesce(v_row.source_name, v_row.source_type, 'unknown');
      v_src_eid  := coalesce(v_row.source_entity_id,
                             v_meta->>'aw_product_id',
                             v_meta->>'product_id',
                             v_meta->>'id',
                             v_meta->>'external_id');
      v_source_url := v_external_url;

      IF v_external_url IS NOT NULL THEN
        v_merchant_dom := lower(substring(v_external_url FROM 'https?://(?:www\.)?([^/:?#]+)'));
      ELSIF v_website IS NOT NULL THEN
        v_merchant_dom := lower(substring(v_website FROM 'https?://(?:www\.)?([^/:?#]+)'));
      END IF;

      v_merchant_id := public.marketplace_resolve_merchant_id(v_merchant_dom, v_src_slug);

      IF v_title IS NULL OR length(v_title) < 2 THEN
        UPDATE public.ingestion_staging SET disposition='rejected', error_message='missing_title', updated_at=now() WHERE id = v_row.id;
        staging_id := v_row.id; listing_id := NULL; action := 'rejected'; RETURN NEXT;
        CONTINUE;
      END IF;
      IF v_business IS NULL THEN v_business := coalesce(v_brand, v_merchant_dom, 'unknown'); END IF;

      v_slug := regexp_replace(lower(extensions.unaccent(v_title)), '[^a-z0-9]+', '-', 'g');
      v_slug := trim(both '-' from substring(v_slug FROM 1 FOR 80));
      IF coalesce(v_src_eid,'') <> '' THEN
        v_slug := v_slug || '-' || substring(md5(v_src_slug || ':' || v_src_eid) FOR 8);
      END IF;

      v_payload := jsonb_strip_nulls(jsonb_build_object(
        'title', v_title, 'price', v_price, 'business', v_business,
        'external_url', v_external_url, 'availability', v_availability
      ));
      v_hash := md5(v_payload::text);

      IF v_row.payload_hash = v_hash AND v_row.disposition = 'committed' THEN
        staging_id := v_row.id; listing_id := v_row.target_record_id; action := 'noop'; RETURN NEXT;
        CONTINUE;
      END IF;

      v_lock_key := hashtextextended(coalesce(v_src_slug || ':' || v_src_eid, v_title), 42);
      PERFORM pg_advisory_xact_lock(v_lock_key);

      v_existing_id := v_row.dedup_match_id;
      IF v_existing_id IS NULL AND v_src_eid IS NOT NULL THEN
        SELECT id INTO v_existing_id
          FROM public.marketplace_listings
         WHERE source_type = v_src_slug AND source_entity_id = v_src_eid
         LIMIT 1;
      END IF;

      IF v_existing_id IS NULL THEN
        INSERT INTO public.marketplace_listings (
          title, description, category, subcategory, category_id,
          price, price_type, currency,
          business_name, business_type, contact_email, contact_phone, website,
          location, images, status, slug,
          source_type, source_entity_id, external_url, affiliate_url,
          merchant_domain, merchant_id, brand,
          availability, in_stock, last_verified_at, last_seen_at,
          link_health, quality_score, lgbti_relevance_score, sensitivity_flags,
          classified_at, review_status, payload_hash
        ) VALUES (
          v_title, v_description, v_category, v_subcategory, v_category_id,
          v_price, v_price_type, v_currency,
          v_business, v_biz_type, v_email, v_phone, v_website,
          v_location, v_images, 'active', v_slug,
          v_src_slug, v_src_eid, v_external_url, v_affiliate_url,
          v_merchant_dom, v_merchant_id, v_brand,
          v_availability, v_in_stock, now(), now(),
          'unchecked', v_qscore, v_relev, v_sens,
          CASE WHEN v_relev IS NOT NULL THEN now() ELSE NULL END,
          coalesce(v_row.review_status,'auto'), v_hash
        )
        RETURNING id INTO v_result_id;
        v_action := 'inserted';
      ELSE
        SELECT price INTO v_prev_price FROM public.marketplace_listings WHERE id = v_existing_id;
        SELECT to_jsonb(t) INTO v_gap_batch_before FROM public.marketplace_listings t WHERE id=v_existing_id FOR UPDATE; UPDATE public.marketplace_listings SET
          title          = coalesce(v_title, title),
          description = description,
          category       = v_category,
          subcategory    = coalesce(v_subcategory, subcategory),
          category_id    = coalesce(v_category_id, category_id),
          price          = coalesce(v_price, price),
          currency       = coalesce(v_currency, currency),
          business_name  = coalesce(v_business, business_name),
          website = website,
          images = images,
          external_url   = coalesce(v_external_url, external_url),
          affiliate_url  = coalesce(v_affiliate_url, affiliate_url),
          merchant_domain= coalesce(v_merchant_dom, merchant_domain),
          merchant_id    = coalesce(v_merchant_id, merchant_id),
          brand          = coalesce(v_brand, brand),
          availability   = v_availability,
          in_stock       = coalesce(v_in_stock, in_stock),
          last_verified_at = now(),
          last_seen_at     = now(),
          quality_score    = coalesce(v_qscore, quality_score),
          lgbti_relevance_score = coalesce(v_relev, lgbti_relevance_score),
          sensitivity_flags     = CASE WHEN v_sens <> '[]'::jsonb THEN v_sens ELSE sensitivity_flags END,
          classified_at    = CASE WHEN v_relev IS NOT NULL THEN now() ELSE classified_at END,
          payload_hash     = v_hash,
          updated_at       = now()
        WHERE id = v_existing_id
        RETURNING id INTO v_result_id;
   SELECT to_jsonb(t) INTO v_gap_batch_after FROM public.marketplace_listings t WHERE id=v_result_id;
   v_gap_batch_donor:=public.merge_gap_fill(public.merge_gap_normalized('marketplace',v_norm,v_enr),
     jsonb_build_object('description',v_description,'website',v_website,'images',to_jsonb(v_images),'contact_email',v_email,'contact_phone',v_phone));
   PERFORM public.merge_gap_write('marketplace_listings',v_result_id,
     public.merge_gap_patch('marketplace',v_gap_batch_after,v_gap_batch_donor));
   SELECT to_jsonb(t) INTO v_gap_batch_after FROM public.marketplace_listings t WHERE id=v_result_id;
        v_action := 'updated';

        IF v_price IS NOT NULL AND (v_prev_price IS NULL OR v_prev_price <> v_price) THEN
          INSERT INTO public.marketplace_price_history (listing_id, price, currency, source_slug, availability)
          VALUES (v_result_id, v_price, v_currency, v_src_slug, v_availability);
        END IF;
      END IF;

      INSERT INTO public.marketplace_listing_sources (listing_id, source_slug, source_entity_id, source_url, raw, payload_hash, confidence, is_primary)
      VALUES (v_result_id, v_src_slug, v_src_eid, v_source_url, v_row.raw_data, v_hash, 1.0, v_action = 'inserted')
      ON CONFLICT (source_slug, source_entity_id) WHERE source_entity_id IS NOT NULL
      DO UPDATE SET listing_id = EXCLUDED.listing_id, raw = EXCLUDED.raw, payload_hash = EXCLUDED.payload_hash, last_seen_at = now();

      IF v_action = 'inserted' AND v_price IS NOT NULL THEN
        INSERT INTO public.marketplace_price_history (listing_id, price, currency, source_slug, availability)
        VALUES (v_result_id, v_price, v_currency, v_src_slug, v_availability);
      END IF;

      UPDATE public.ingestion_staging SET
        disposition      = 'committed',
        target_record_id = v_result_id,
        payload_hash     = v_hash,
        processed_at     = now(),
        updated_at       = now()
      WHERE id = v_row.id;

      INSERT INTO public.ingestion_events (staging_id, stage, new_status, actor, payload)
      VALUES (v_row.id, 'commit', 'committed', 'commit_marketplace_staging_batch',
              jsonb_build_object('listing_id',v_result_id,'action',v_action,'price',v_price,'field_transfer',public.merge_gap_changes('marketplace',v_gap_batch_before,v_gap_batch_after)));

      staging_id := v_row.id;
      listing_id := v_result_id;
      action     := v_action;
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.ingestion_staging SET
        disposition   = 'rejected',
        error_message = 'commit_err: ' || SQLERRM,
        updated_at    = now()
      WHERE id = v_row.id;
      INSERT INTO public.ingestion_events (staging_id, stage, new_status, actor, payload)
      VALUES (v_row.id, 'commit', 'rejected', 'commit_marketplace_staging_batch',
              jsonb_build_object('error', SQLERRM));
      staging_id := v_row.id;
      listing_id := NULL;
      action     := 'error';
      RETURN NEXT;
    END;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pipeline_review_gate_candidates_cohort(p_target_table text, p_staging_ids uuid[], p_batch_size integer DEFAULT 50, p_entity_type text DEFAULT NULL::text, p_pipeline_run_id uuid DEFAULT NULL::uuid, p_sweep boolean DEFAULT false, p_force_review boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare result jsonb;
begin
 perform public.assert_admin_or_internal();
 if cardinality(p_staging_ids) not between 1 and 10 then raise exception 'Invalid cohort';end if;
 select coalesce(jsonb_agg(payload order by priority,created_at,id),'[]'::jsonb) into result from (
  select s.id,s.created_at,
   case when s.enriched_data->>'quality_status'='rejected'
     or (nullif(s.enriched_data->>'quality_status','') is not null and s.enriched_data->>'auto_publish'='true') then 0 else 1 end priority,
   jsonb_build_object('id',s.id,'ai_confidence_score',s.ai_confidence_score,'ai_validation_status',s.ai_validation_status,
    'review_status',s.review_status,'enriched_data',s.enriched_data,'target_table',s.target_table,
    'source_name',s.source_name,'entity_type',s.entity_type) payload
  from public.ingestion_staging s
  left join public.source_reliability reliability on reliability.source_slug=s.source_name and reliability.entity_type=s.entity_type
  where s.target_table=p_target_table AND s.id=ANY(p_staging_ids) AND s.ai_validation_status='approved' and s.disposition='pending'
   and (s.review_status='pending_review' or (not p_sweep and s.review_status='auto'))
   and (p_entity_type is null or s.entity_type=p_entity_type)
   and (p_sweep or p_pipeline_run_id is null or s.pipeline_run_id=p_pipeline_run_id)
   and (s.target_table is distinct from 'news_articles' or s.review_status='auto'
    or s.enriched_data->>'quality_status'='rejected'
    or (not p_force_review and nullif(s.enriched_data->>'quality_status','') is not null
      and s.enriched_data->>'auto_publish'='true' and coalesce(reliability.weight,1)>=0.40))
  order by priority,s.created_at,s.id
  limit greatest(0,least(coalesce(p_batch_size,50),2000))
 ) candidates;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION public.marketplace_relevance_candidates_cohort(p_staging_ids uuid[], p_limit integer DEFAULT 25, p_pipeline_run_id uuid DEFAULT NULL::uuid, p_source_names text[] DEFAULT '{}'::text[], p_jev_only boolean DEFAULT false, p_newest boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',current_user) not in ('service_role','postgres') then
  raise exception 'Service actor required' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(candidate)-'created_at' order by case when p_newest then candidate.created_at end desc,case when not p_newest then candidate.created_at end asc,candidate.id),'[]'::jsonb) into result from (
  select s.id,s.entity_type,s.source_name,s.normalized_data,s.updated_at,s.created_at,
   jsonb_strip_nulls(jsonb_build_object('title',s.raw_data->'title','name',s.raw_data->'name','summary',s.raw_data->'summary',
    'content',s.raw_data->'content','body',s.raw_data->'body','description',s.raw_data->'description','excerpt',s.raw_data->'excerpt')) raw_data
  from public.ingestion_staging s where s.id=ANY(p_staging_ids) AND s.target_table='marketplace_listings' and s.disposition='pending'
   and s.ai_validation_status='approved' and s.classification_result is null
   and s.dedup_status in('pending','unique','merge_candidate')
   and (p_pipeline_run_id is null or s.pipeline_run_id=p_pipeline_run_id)
   and (coalesce(cardinality(p_source_names),0)=0 or s.source_name=any(p_source_names))
   and (not coalesce(p_jev_only,false) or s.source_name in('ohmyfantasy','autostraddle'))
   and not exists(select 1 from public.admin_review_decisions d where d.queue_key='staging' and d.item_id=s.id and d.actor_kind='staff')
  order by case when p_newest then s.created_at end desc,case when not p_newest then s.created_at end asc,s.id
  limit greatest(0,least(coalesce(p_limit,25),100))
 ) candidate;
 return result;
end $function$;

REVOKE ALL ON FUNCTION public.pipeline_review_gate_candidates_cohort(text,uuid[],integer,text,uuid,boolean,boolean),public.marketplace_relevance_candidates_cohort(uuid[],integer,uuid,text[],boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pipeline_review_gate_candidates_cohort(text,uuid[],integer,text,uuid,boolean,boolean),public.marketplace_relevance_candidates_cohort(uuid[],integer,uuid,text[],boolean,boolean) TO service_role;

CREATE FUNCTION public.run_ingestion_domain_sql_stage(p_lease_token uuid,p_stage text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_domain text;v_ids uuid[];v_fn text;v_result jsonb:='[]';v_job uuid;v_rec record;
 v_processed integer:=0;v_changed integer:=0;v_failed integer:=0;v_before integer;v_after integer;v_rows integer;
BEGIN
 IF NOT public.ingestion_domain_lease_valid(p_lease_token) THEN RAISE EXCEPTION 'stale ingestion lease' USING ERRCODE='40001';END IF;
 SELECT q.domain,array_agg(q.staging_id) INTO v_domain,v_ids FROM api_private.ingestion_domain_queue q
 WHERE q.lease_token=p_lease_token AND q.lease_expires_at>now() GROUP BY q.domain;
 PERFORM 1 FROM api_private.ingestion_domain_queue WHERE lease_token=p_lease_token FOR UPDATE;
 IF v_domain IS NULL OR cardinality(v_ids)>10 THEN RAISE EXCEPTION 'invalid cohort';END IF;
 PERFORM set_config('app.ingestion_staging_ids',v_ids::text,true);
 PERFORM set_config('matching.news_commit_staging_ids',v_ids::text,true);
 SELECT count(*) INTO v_before FROM public.ingestion_events WHERE staging_id=ANY(v_ids) AND stage='commit' AND payload ? 'error';
 IF p_stage='commit' THEN
  v_fn:=CASE v_domain WHEN 'venue' THEN 'commit_venue_staging_batch' WHEN 'event' THEN 'commit_event_staging_batch'
   WHEN 'personality' THEN 'commit_personality_staging_batch' WHEN 'news' THEN 'commit_news_staging_batch'
   WHEN 'marketplace' THEN 'commit_marketplace_staging_batch' END;
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(c)),''[]''::jsonb) FROM public.%I($1) c',v_fn) INTO v_result USING cardinality(v_ids);
  SELECT count(*),count(*) FILTER(WHERE r->>'action' IN('inserted','updated')),count(*) FILTER(WHERE r->>'action' IN('error','rejected'))
  INTO v_processed,v_changed,v_failed FROM jsonb_array_elements(v_result) r;
 ELSIF p_stage='commit_backlog' AND v_domain='news' THEN
  FOR v_job IN SELECT DISTINCT job_id FROM public.ingestion_staging WHERE id=ANY(v_ids) AND job_id IS NOT NULL
   AND disposition='pending' AND coalesce(review_status,'auto') NOT IN('pending_review','rejected')
   AND coalesce(enriched_data->>'quality_status','') NOT IN('rejected','review','')
  LOOP
   SELECT * INTO v_rec FROM public.news_commit_staging_batch(v_job,null,cardinality(v_ids));
   v_processed:=v_processed+coalesce(v_rec.inserted,0)+coalesce(v_rec.updated,0)+coalesce(v_rec.skipped,0)+coalesce(v_rec.errors,0);
   v_changed:=v_changed+coalesce(v_rec.inserted,0)+coalesce(v_rec.updated,0);v_failed:=v_failed+coalesce(v_rec.errors,0);
   v_result:=v_result||coalesce(v_rec.details,'[]');
  END LOOP;
 ELSIF p_stage='propagate' AND v_domain='marketplace' THEN
  WITH latest AS MATERIALIZED(
   SELECT DISTINCT ON(s.target_record_id) s.target_record_id lid,s.classification_result c,s.disposition,s.review_status
   FROM public.ingestion_staging s JOIN public.marketplace_listings l ON l.id=s.target_record_id
   WHERE s.id=ANY(v_ids) AND s.entity_type='marketplace' AND s.classification_result IS NOT NULL AND l.lgbti_relevance_score IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.ingestion_staging newer WHERE newer.target_record_id=s.target_record_id
     AND newer.entity_type='marketplace' AND newer.classification_result IS NOT NULL
     AND (newer.updated_at,newer.id)>(s.updated_at,s.id))
   ORDER BY s.target_record_id,s.updated_at DESC,s.id
  ),cand AS(SELECT * FROM latest WHERE disposition='committed' AND review_status='approved'
   AND c @> '{"lgbti_relevant":true}' AND c->>'routing_decision' IS DISTINCT FROM 'review'
   AND CASE WHEN jsonb_typeof(c->'lgbti_relevance_score')='number' THEN(c->>'lgbti_relevance_score')::numeric BETWEEN 0.7 AND 1 ELSE false END)
  UPDATE public.marketplace_listings l SET lgbti_relevance_score=(cand.c->>'lgbti_relevance_score')::numeric,
   sensitivity_flags=coalesce(cand.c->'sensitivity_flags','[]'),classified_at=now(),updated_at=now()
  FROM cand WHERE l.id=cand.lid AND l.lgbti_relevance_score IS NULL;
  GET DIAGNOSTICS v_changed=ROW_COUNT;v_processed:=v_changed;
 ELSE RAISE EXCEPTION 'unsupported SQL stage';END IF;
 SELECT count(*) INTO v_after FROM public.ingestion_events WHERE staging_id=ANY(v_ids) AND stage='commit' AND payload ? 'error';
 v_failed:=greatest(v_failed,v_after-v_before);
 RETURN jsonb_build_object('items_examined',cardinality(v_ids),'items_processed',greatest(v_processed,v_changed+v_failed),
  'items_succeeded',v_changed,'items_failed',v_failed,'results',v_result);
END $fn$;
REVOKE ALL ON FUNCTION public.run_ingestion_domain_sql_stage(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_ingestion_domain_sql_stage(uuid,text) TO service_role;
;
