-- Typesense sync: quarantine documents Typesense keeps rejecting.
--
-- Before this, a document whose import returned success:false was never
-- acknowledged, so claim_typesense_search_changes re-leased it every 2 minutes
-- forever and the Worker cron threw on every run, which also skipped the
-- semantic sync that runs after it in the same cron.
--
-- Only a DOCUMENT-level rejection counts. A failed HTTP request, a timeout or a
-- NAS outage leaves attempts untouched: those rows just re-lease and retry, so
-- an outage can never quarantine good documents.
--
-- record_typesense_search_rejections matches by REVISION, so a newer write to
-- the same document is never charged for an older version's rejection. A new
-- write also clears the quarantine: changed content deserves a fresh try.
-- Rejections back off 2, 4, 8, 16 minutes; the fifth quarantines the row.

alter table public.typesense_search_changes
  add column if not exists attempts int not null default 0,
  add column if not exists last_error text,
  add column if not exists quarantined_at timestamptz;

-- Patch the two existing functions instead of restating them, so a later
-- live edit to their bodies is not silently reverted.
do $patch$
declare
  v_src text;
  v_new text;
begin
  v_src := pg_get_functiondef('api_private.queue_typesense_search_change()'::regprocedure);
  v_new := replace(v_src,
    'on conflict (doc_id) do update set revision = excluded.revision;',
    'on conflict (doc_id) do update set revision = excluded.revision, attempts = 0, last_error = null, quarantined_at = null;');
  if (length(v_new) - length(v_src)) <> 2 * length(', attempts = 0, last_error = null, quarantined_at = null') then
    raise exception 'queue_typesense_search_change: expected exactly 2 on-conflict clauses to patch';
  end if;
  execute v_new;

  v_src := pg_get_functiondef('public.claim_typesense_search_changes()'::regprocedure);
  v_new := replace(v_src,
    'where q.lease_until is null or q.lease_until < now()',
    'where (q.lease_until is null or q.lease_until < now()) and q.quarantined_at is null');
  if v_new = v_src then
    raise exception 'claim_typesense_search_changes: lease predicate not found';
  end if;
  execute v_new;
end
$patch$;

create function public.record_typesense_search_rejections(p_rejections jsonb)
returns int
language sql
set search_path = pg_catalog
as $function$
  with r as (
    select (e->>'revision')::bigint as revision, left(e->>'error', 500) as error
    from jsonb_array_elements(coalesce(p_rejections, '[]'::jsonb)) e
  ), updated as (
    update public.typesense_search_changes q
    set attempts = q.attempts + 1,
        last_error = r.error,
        lease_until = now() + make_interval(mins => 2 * power(2, q.attempts)::int),
        quarantined_at = case when q.attempts + 1 >= 5 then now() end
    from r where q.revision = r.revision
    returning 1
  )
  select count(*)::int from updated;
$function$;

revoke all on function public.record_typesense_search_rejections(jsonb) from public, anon, authenticated;
grant execute on function public.record_typesense_search_rejections(jsonb) to service_role;

do $verify$
begin
  if position('quarantined_at is null' in regexp_replace(pg_get_functiondef('public.claim_typesense_search_changes()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'claim does not skip quarantined rows';
  end if;
  if position('quarantined_at = null' in regexp_replace(pg_get_functiondef('api_private.queue_typesense_search_change()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'a new revision does not clear quarantine';
  end if;
  if has_function_privilege('anon', 'public.record_typesense_search_rejections(jsonb)', 'execute') then
    raise exception 'anon can record rejections';
  end if;
end
$verify$;
