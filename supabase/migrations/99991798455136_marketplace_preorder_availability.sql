-- Pre-order and backorder are listing states, not "sold out".
--
-- Measured 2026-12-28: all 1,110 active salzgeber.shop listings were
-- out_of_stock, while the shop marks them schema.org/PreOrder with a working
-- cart button. source-shop-crawl folded PreOrder/BackOrder into in_stock=false.
-- The crawler now sends metadata.availability ('preorder' | 'backorder' | ...)
-- with in_stock=null for those two. Both commit paths:
--   1. take availability from the metadata when in_stock is unknown, and
--   2. clear a stored in_stock for preorder/backorder instead of keeping the
--      old false (coalesce(v_in_stock, in_stock) would keep it forever).
-- Patched from the live definitions with anchors counted exactly once.
set lock_timeout = '5s';

do $patch$
declare
  f regprocedure;
  v_src text;
  v_n int;
  v_avail_from text := $a$ELSE coalesce(v_norm->>'availability', 'unknown') END;$a$;
  v_avail_to   text := $a$ELSE coalesce(v_norm->>'availability', v_meta->>'availability', 'unknown') END;$a$;
  v_stock_re   text := 'in_stock(\s+)= coalesce\(v_in_stock, in_stock\),';
  v_stock_to   text := 'in_stock\1= CASE WHEN v_availability IN (''preorder'', ''backorder'') THEN NULL ELSE coalesce(v_in_stock, in_stock) END,';
begin
  foreach f in array array[
    'public.commit_marketplace_staging_item(uuid,text)'::regprocedure,
    'public.commit_marketplace_staging_batch(integer,uuid)'::regprocedure]
  loop
    v_src := pg_get_functiondef(f);
    if position($a$v_meta->>'availability'$a$ in v_src) > 0 then continue; end if;
    v_n := (length(v_src) - length(replace(v_src, v_avail_from, ''))) / length(v_avail_from);
    if v_n <> 1 then raise exception '%: availability fallback found % times', f, v_n; end if;
    select count(*) into v_n from regexp_matches(v_src, v_stock_re, 'g');
    if v_n <> 1 then raise exception '%: in_stock update found % times', f, v_n; end if;
    v_src := replace(v_src, v_avail_from, v_avail_to);
    v_src := regexp_replace(v_src, v_stock_re, v_stock_to);
    execute v_src;
  end loop;
end
$patch$;

do $verify$
declare f regprocedure; v_src text;
begin
  foreach f in array array[
    'public.commit_marketplace_staging_item(uuid,text)'::regprocedure,
    'public.commit_marketplace_staging_batch(integer,uuid)'::regprocedure]
  loop
    v_src := pg_get_functiondef(f);
    if position($a$v_meta->>'availability'$a$ in v_src) = 0 then
      raise exception 'P1 failed: % does not read metadata availability', f;
    end if;
    if position($a$IN ('preorder', 'backorder') THEN NULL$a$ in v_src) = 0 then
      raise exception 'P2 failed: % keeps a stale in_stock for pre-orders', f;
    end if;
  end loop;
end
$verify$;

reset lock_timeout;
