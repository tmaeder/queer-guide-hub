-- The marketplace quality snapshot was auto-paused after 240-second
-- timeouts. Reduce materialization width, reuse the existing active listing
-- ID set, and filter failed images before the separate failure-count pass.
-- The metrics retain their exact original inclusion rules (including the
-- all-linked-images state counts and active-only failure counts).
-- Do not run snapshots, change scores, alter automation schedules or resume.
do $snapshot_patch$
declare
  v_oid oid := to_regprocedure('public.run_marketplace_quality_snapshot()');
  v_src text;
  v_meta jsonb;
  p record;
  n integer;
begin
  if v_oid is null then raise exception 'Marketplace snapshot function missing'; end if;
  select pg_get_functiondef(v_oid),to_jsonb(proc)-'prosrc'-'prosqlbody'
    into v_src,v_meta from pg_proc proc where oid=v_oid;
  if position('description_length BETWEEN 1 AND 79' in v_src)>0
     and position('FROM linked_images ia JOIN active_listings ml' in v_src)>0 then return; end if;
  for p in select * from(values
    ($old$SELECT source_type,department,btrim(coalesce(description,'')) description,images,merchant_id,$old$, $new$SELECT id,source_type,department,
      length(btrim(coalesce(description,''))) description_length,
      md5(lower(btrim(coalesce(description,'')))) description_hash,
      coalesce(array_length(images,1),0)=0 AS no_image,merchant_id,$new$, 1),
    ($old$SELECT ial.entity_id,ia.id,ia.width,ia.height,ia.optimization_status,ia.alt_text$old$, $new$SELECT ial.entity_id,ia.id,ia.width,ia.height,ia.optimization_status,coalesce(btrim(ia.alt_text),'')='' AS alt_missing$new$, 1),
    ($old$bool_or(coalesce(btrim(alt_text),'')='') alt_missing$old$, $new$bool_or(alt_missing) alt_missing$new$, 1),
    ($old$SELECT md5(lower(description)) h, count(*) n
    FROM active_listings WHERE description<>''$old$, $new$SELECT description_hash h, count(*) n
    FROM active_listings WHERE description_length>0$new$, 1),
    ($old$FROM linked_images ia JOIN public.marketplace_listings ml ON ml.id=ia.entity_id
    WHERE ml.status='active'
      AND ia.width IS NOT NULL AND ia.width>0$old$, $new$FROM linked_images ia JOIN active_listings ml ON ml.id=ia.entity_id
    WHERE ia.width IS NOT NULL AND ia.width>0$new$, 1),
    ($old$count(*) FILTER(WHERE description='') no_description$old$, $new$count(*) FILTER(WHERE description_length=0) no_description$new$, 1),
    ($old$count(*) FILTER(WHERE length(description) BETWEEN 1 AND 79) thin_description$old$, $new$count(*) FILTER(WHERE description_length BETWEEN 1 AND 79) thin_description$new$, 1),
    ($old$count(*) FILTER(WHERE coalesce(array_length(images,1),0)=0) no_image$old$, $new$count(*) FILTER(WHERE no_image) no_image$new$, 1),
    ($old$SELECT count(*) FROM public.marketplace_listings x WHERE x.status='active' AND NOT EXISTS(SELECT 1 FROM public.marketplace_listing_sources s WHERE s.listing_id=x.id)$old$, $new$SELECT count(*) FROM active_listings x WHERE NOT EXISTS(SELECT 1 FROM public.marketplace_listing_sources s WHERE s.listing_id=x.id)$new$, 1),
    ($old$SELECT count(*) FROM public.marketplace_listings x WHERE x.status='active' AND NOT EXISTS(SELECT 1 FROM image_states ims WHERE ims.entity_id=x.id AND ims.optimized)$old$, $new$SELECT count(*) FROM active_listings x WHERE NOT EXISTS(SELECT 1 FROM image_states ims WHERE ims.entity_id=x.id AND ims.optimized)$new$, 1),
    ($old$description='' OR department='other' OR merchant_id IS NULL OR coalesce(array_length(images,1),0)=0$old$, $new$description_length=0 OR department='other' OR merchant_id IS NULL OR no_image$new$, 2)
  ) parts(old_text,new_text,expected)
  loop
    n := (length(v_src)-length(replace(v_src,p.old_text,'')))/length(p.old_text);
    if n<>p.expected then
      raise exception 'Marketplace quality snapshot anchor changed: %',left(p.old_text,80);
    end if;
    v_src := replace(v_src,p.old_text,p.new_text);
  end loop;
  execute v_src;
  if v_meta is distinct from (select to_jsonb(proc)-'prosrc'-'prosqlbody' from pg_proc proc where oid=v_oid)
    then raise exception 'Marketplace snapshot function attributes changed'; end if;
end
$snapshot_patch$;

do $failure_patch$
declare
  v_oid oid := to_regprocedure('public.marketplace_image_failure_metrics()');
  v_src text;
  v_meta jsonb;
  p record;
  n integer;
begin
  if v_oid is null then raise exception 'Marketplace image failure metric function missing'; end if;
  select pg_get_functiondef(v_oid),to_jsonb(proc)-'prosrc'-'prosqlbody'
    into v_src,v_meta from pg_proc proc where oid=v_oid;
  if position('AND ml.status=''active'' AND ia.optimization_status=''failed''' in v_src)>0 then return; end if;
  -- All returned measures are count(DISTINCT entity_id) FILTER (WHERE failed).
  -- Filtering failed earlier and dropping the redundant link-row DISTINCT
  -- cannot change any of these per-listing counts or retry/terminal overlap.
  for p in select * from(values
    ($old$SELECT DISTINCT ial.entity_id,ia.id,ia.optimization_status,ia.metadata$old$, $new$SELECT ial.entity_id,ia.optimization_status,ia.metadata$new$, 1),
    ($old$WHERE ial.entity_type='marketplace_listing' AND ml.status='active'$old$, $new$WHERE ial.entity_type='marketplace_listing' AND ml.status='active' AND ia.optimization_status='failed'$new$, 1)
  ) parts(old_text,new_text,expected)
  loop
    n := (length(v_src)-length(replace(v_src,p.old_text,'')))/length(p.old_text);
    if n<>p.expected then
      raise exception 'Marketplace failure metric anchor changed: %',left(p.old_text,80);
    end if;
    v_src := replace(v_src,p.old_text,p.new_text);
  end loop;
  execute v_src;
  if v_meta is distinct from (select to_jsonb(proc)-'prosrc'-'prosqlbody' from pg_proc proc where oid=v_oid)
    then raise exception 'Marketplace failure metric function attributes changed'; end if;
end
$failure_patch$;
