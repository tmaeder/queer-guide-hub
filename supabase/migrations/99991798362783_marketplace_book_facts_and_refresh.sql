-- Book facts from the importer reach the listing, and refreshed rows reach it at all.
--
-- 1. No function wrote publisher, book_format or book_language; three rows had
--    them, all typed in by hand. source-shop-crawl now sends them. They fill an
--    empty column and never replace a value (merge_gap_patch).
-- 2. marketplace_staging_stall_resolution commits re-fetched copies of listings
--    that already passed relevance. Three runs in a row waited on one listing
--    another job had locked, so it auto-paused on 2026-12-19 and price, stock
--    and text updates have piled up since. It now skips a locked listing until
--    the next run.
-- 3. Rows without a description were judged "no queer-relevant signals": the
--    classifier had only a title. For a copy of a live listing that passed
--    relevance, that verdict has no evidence behind it and the listing's stands.
-- 4. The Salzgeber catalogues hold 1,100 products and were read ten a day.
set local lock_timeout = '5s';

do $patch$
declare r record; v_def text;
begin
  for r in select * from (values
    ('public.merge_gap_fields(text)',
     $a$ARRAY['website','images','image_url','contact_email','contact_phone']$a$,
     $b$ARRAY['website','images','image_url','contact_email','contact_phone','publisher','book_format','book_language']$b$),
    ('public.merge_gap_normalized(text,jsonb,jsonb)',
     $a$'contact_phone',d->'phone')); END IF;$a$,
     $b$'contact_phone',d->'phone',
    'publisher',n#>'{metadata,publisher}','book_format',n#>'{metadata,book_format}',
    'book_language',case when n#>>'{metadata,book_language}' ~ '^[a-z]{2}$' then n#>'{metadata,book_language}' end)); END IF;$b$),
    ('public.commit_marketplace_staging_batch(integer,uuid)',
     $a$v_action := 'inserted';$a$,
     $b$v_action := 'inserted';
        PERFORM public.merge_gap_write('marketplace_listings',v_result_id,public.merge_gap_patch('marketplace',
          (SELECT to_jsonb(t) FROM public.marketplace_listings t WHERE id=v_result_id),
          public.merge_gap_normalized('marketplace',v_norm,v_enr)));$b$),
    ('public.commit_marketplace_staging_item(uuid,text)',
     $a$v_action := 'inserted';$a$,
     $b$v_action := 'inserted';
    PERFORM public.merge_gap_write('marketplace_listings',v_result_id,public.merge_gap_patch('marketplace',
      (SELECT to_jsonb(t) FROM public.marketplace_listings t WHERE id=v_result_id),
      public.merge_gap_normalized('marketplace',v_norm,v_enr)));$b$),
    ('api_private.marketplace_stall_group(ingestion_staging)',
     $a$and (s.classification_result->>'answer_confidence')::numeric >= 0.6 then 'legacy_true'$a$,
     $b$and (s.classification_result->>'answer_confidence')::numeric >= 0.6 then 'legacy_true'
    when s.error_message = 'relevance_needs_review' and s.dedup_status = 'duplicate'
      and s.classification_result->>'classifier' = 'legacy_cf_validated_v2'
      and nullif(btrim(s.normalized_data->>'description'), '') is null
      and exists (select 1 from public.marketplace_listings l
                  where l.id = s.dedup_match_id and l.source_type = s.source_type and l.source_entity_id = s.source_entity_id
                    and l.status = 'active' and l.lgbti_relevance_score >= 0.5) then 'inherit'$b$),
    ('api_private.resolve_marketplace_staging_stalls(integer,boolean)',
     $a$  select coalesce(jsonb_object_agg(grp, n), '{}') into v_by$a$,
     $b$  -- A listing another job holds waits for the next run instead of stopping this one.
  with free as materialized (
    select l.id from public.marketplace_listings l where l.id in (select listing_id from _mss) order by l.id for update skip locked)
  delete from _mss m where m.listing_id is not null and not exists (select 1 from free f where f.id = m.listing_id)
    and exists (select 1 from public.marketplace_listings l where l.id = m.listing_id);

  select coalesce(jsonb_object_agg(grp, n), '{}') into v_by$b$),
    ('api_private.resolve_marketplace_staging_stalls(integer,boolean)',
     $a$ai_confidence_score = m.score, updated_at = now()$a$,
     $b$ai_confidence_score = m.score, error_message = null, updated_at = now()$b$)
  ) x(fn, a, b) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.b in v_def) > 0 then continue; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
    if (length(v_def) - length(replace(v_def, r.a, ''))) / length(r.a) <> 1 then
      raise exception 'anchor not found exactly once in %', r.fn;
    end if;
    execute replace(v_def, r.a, r.b);
  end loop;
end $patch$;

update public.marketplace_merchants set config = config || '{"lookahead": 40}'::jsonb
where provider = 'crawl' and slug in ('salzgeber-buch', 'salzgeber-film') and coalesce((config->>'lookahead')::int, 0) < 40;

update public.admin_automations set enabled = true, consecutive_failures = 0
where slug = 'marketplace_staging_stall_resolution' and not enabled;
select cron.schedule(a.action->>'jobname', a.schedule, a.action->>'command') from public.admin_automations a
where a.slug = 'marketplace_staging_stall_resolution' and a.action ? 'command'
  and not exists (select 1 from cron.job where jobname = a.action->>'jobname');
