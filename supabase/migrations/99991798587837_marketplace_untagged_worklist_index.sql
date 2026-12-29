-- marketplace_due_for_tagging tier 1 times out under load.
--
-- marketplace_tag_backfill failed 4 of 20 runs between 2026-12-27 and
-- 2026-12-29 with "canceling statement due to statement timeout" (PostgREST's
-- 8 s limit) on its work-list RPC. Tier 1 walks marketplace_listings_updated_at_idx
-- across all 77k listings and filters out ~21.5k rows to find 150 untagged
-- active ones: 29,001 shared blocks warm, which a cold or contended call cannot
-- read inside 8 s.
--
-- A partial index on exactly tier 1's predicate (status='active' and
-- tagged_at is null, ~26k rows) in tier 1's sort order makes the scan stop
-- after ~166 rows (measured on prod 2026-12-29). Tier 2 has the same predicate
-- and sort, so it uses the index too.
-- Tiers 3/4 (active, tagged rows) already have their separate tagged-order
-- index in production. Do not create another index or alter the work-list RPC.
--
-- A plain CREATE INDEX blocks writes to marketplace_listings while it builds
-- (build duration depends on table size and load). Retry only the short lock
-- acquisition; the build itself is not time-bounded by lock_timeout. After
-- twenty failed acquisitions, fail closed. Schedule rollout at low write load.

do $build$
declare
  v_try int := 0;
begin
  loop
    begin
      set local lock_timeout = '3s';
      create index if not exists marketplace_listings_untagged_worklist_idx
        on public.marketplace_listings (updated_at, id)
        where status = 'active' and tagged_at is null;
      exit;
    exception when lock_not_available then
      v_try := v_try + 1;
      if v_try >= 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$build$;

do $verify$
begin
  if not exists (
    select 1
    from pg_catalog.pg_index x
    join pg_catalog.pg_class i on i.oid = x.indexrelid
    join pg_catalog.pg_namespace n on n.oid = i.relnamespace
    join pg_catalog.pg_am am on am.oid = i.relam
    join pg_catalog.pg_attribute a on a.attrelid = x.indrelid
      and a.attname = 'updated_at' and not a.attisdropped
    join pg_catalog.pg_attribute b on b.attrelid = x.indrelid
      and b.attname = 'id' and not b.attisdropped
    join pg_catalog.pg_opclass oc_a on oc_a.oid = x.indclass[0]
    join pg_catalog.pg_opclass oc_b on oc_b.oid = x.indclass[1]
    where n.nspname = 'public'
      and i.relname = 'marketplace_listings_untagged_worklist_idx'
      and i.relkind = 'i' and x.indrelid = 'public.marketplace_listings'::regclass
      and am.amname = 'btree'
      and x.indisvalid and x.indisready and x.indislive
      and not x.indisunique and not x.indisexclusion
      and x.indnkeyatts = 2 and x.indnatts = 2 and x.indexprs is null
      and x.indkey[0] = a.attnum and x.indkey[1] = b.attnum
      and x.indoption[0] = 0 and x.indoption[1] = 0
      and oc_a.opcdefault and oc_b.opcdefault
      and oc_a.opcintype = a.atttypid and oc_b.opcintype = b.atttypid
      and x.indcollation[0] = a.attcollation and x.indcollation[1] = b.attcollation
      and pg_catalog.pg_get_expr(x.indpred, x.indrelid, false)
        = '((status = ''active''::text) AND (tagged_at IS NULL))'
  ) then
    raise exception 'marketplace_listings_untagged_worklist_idx missing or wrong shape';
  end if;
end
$verify$;
