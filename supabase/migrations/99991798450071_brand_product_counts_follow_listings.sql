-- marketplace_brands.product_count was only recomputed once a week and only for
-- brands that still had an active listing. 320 of 5,825 counters were wrong, 62 of
-- them on brands without any active product. The review queue showed some of them,
-- and default deny then closed the cases with "missing_source", although our own
-- tables prove the error. The repair job skipped waived findings, so it never ran.
--
-- 1. Every change of status, duplicate link or brand on a listing queues the brand;
--    a job recounts queued brands every two minutes. A queue, not a direct update:
--    bulk imports would otherwise lock popular brands row by row.
-- 2. recount_marketplace_brands() is the only recount: it writes the audit rows and
--    checks the findings again, including those closed automatically.
-- 3. Default deny no longer closes errors that the database itself proves.
-- 4. The weekly registration counted merged duplicates; it uses the same rule now.

create table api_private.brand_count_queue (
  id bigint generated always as identity primary key,
  brand_key text not null
);
alter table api_private.brand_count_queue enable row level security;
revoke all on api_private.brand_count_queue from public, anon, authenticated;

create or replace function api_private.queue_brand_count()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if tg_table_name = 'marketplace_brands' then
    insert into api_private.brand_count_queue(brand_key) values (new.brand_key);
    return null;
  end if;
  if tg_op <> 'INSERT' and old.brand_key is not null then
    insert into api_private.brand_count_queue(brand_key) values (old.brand_key);
  end if;
  if tg_op <> 'DELETE' and new.brand_key is not null
     and (tg_op = 'INSERT' or new.brand_key is distinct from old.brand_key) then
    insert into api_private.brand_count_queue(brand_key) values (new.brand_key);
  end if;
  return null;
end;
$function$;
revoke all on function api_private.queue_brand_count() from public, anon, authenticated;

create or replace function api_private.recount_marketplace_brands(
  p_keys text[] default null, p_batch integer default 200, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  r record;
  changed integer := 0;
  rechecked integer := 0;
begin
  for r in
    select b.id, b.slug, b.display_name, b.product_count as stored, coalesce(a.n, 0) as actual,
      exists (select 1 from public.entity_quality_findings f where f.entity_type = 'marketplace_brand'
        and f.entity_id = b.id and f.dimension = 'product_linkage' and f.reason_code = 'product_count_drift') as reported
    from public.marketplace_brands b
    left join (select l.brand_key, count(*)::integer as n from public.marketplace_listings l
      where l.status = 'active' and l.duplicate_of_id is null and (p_keys is null or l.brand_key = any (p_keys))
      group by l.brand_key) a on a.brand_key = b.brand_key
    where (p_keys is null or b.brand_key = any (p_keys))
      and (b.product_count is distinct from coalesce(a.n, 0)
        or exists (select 1 from public.entity_quality_findings f where f.entity_type = 'marketplace_brand'
          and f.entity_id = b.id and f.dimension = 'product_linkage' and f.reason_code = 'product_count_drift'))
    order by b.id limit greatest(0, least(coalesce(p_batch, 200), 1000))
    for update of b skip locked
  loop
    changed := changed + (r.stored is distinct from r.actual)::integer;
    rechecked := rechecked + r.reported::integer;
    if p_dry_run is distinct from false then continue; end if;
    if r.stored is distinct from r.actual then
      -- Routine recounts are in content_revisions; a repaired error also gets its audit row.
      if p_keys is null or r.reported then
        insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
        values ('marketplace_brand', r.id, 'recompute_active_canonical_product_count', to_jsonb(r.stored), to_jsonb(r.actual));
      end if;
      update public.marketplace_brands set product_count = r.actual, updated_at = now() where id = r.id;
    end if;
    with checked as (
      select f.id, to_jsonb(f) as before, v.*
      from public.entity_quality_findings f
      join (values
        ('product_linkage', 'pass', 'product_count_matches', jsonb_build_object('stored', r.actual, 'actual', r.actual)),
        ('identity', case when r.slug is not null and nullif(btrim(r.display_name), '') is not null and r.actual > 0
            then 'pass' else 'fail' end,
          case when r.slug is null then 'slug_missing' when r.actual = 0 then 'no_active_products' else 'identity_complete' end,
          jsonb_build_object('slug', r.slug, 'display_name', r.display_name, 'products', r.actual))
      ) v(dimension, state, reason_code, evidence) on v.dimension = f.dimension
      where f.entity_type = 'marketplace_brand' and f.entity_id = r.id
        and f.state <> 'not_applicable'
        and (f.reason_code is distinct from v.reason_code or f.state is distinct from v.state)
      for update of f
    ), logged as (
      insert into public.business_brand_quality_events(entity_type, entity_id, dimension, previous_value, new_value, reason_code)
      select 'marketplace_brand', r.id, c.dimension, c.before,
        jsonb_build_object('state', c.state, 'reason_code', c.reason_code, 'human_reviewed', false), 'product_count_recomputed'
      from checked c
    )
    update public.entity_quality_findings f set state = c.state, reason_code = c.reason_code,
      evidence = c.evidence || jsonb_build_object('repair_source', 'recount_marketplace_brands'),
      checked_at = now(), waived_at = null, waived_by = null, waiver_note = null
    from checked c where f.id = c.id;
  end loop;
  return jsonb_build_object('dry_run', p_dry_run is distinct from false, 'changed', changed, 'rechecked', rechecked);
end;
$function$;
revoke all on function api_private.recount_marketplace_brands(text[], integer, boolean) from public, anon, authenticated;

create or replace function api_private.run_brand_product_counts(p_batch integer default 1000)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  keys text[];
  result jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('brand_product_counts')) then
    return jsonb_build_object('skipped', 'already_running');
  end if;
  with taken as (
    delete from api_private.brand_count_queue where id in (
      select id from api_private.brand_count_queue order by id limit greatest(1, least(p_batch, 5000)) for update skip locked)
    returning brand_key)
  select array_agg(distinct brand_key) into keys from taken;
  if keys is null then return jsonb_build_object('queued', 0); end if;
  result := api_private.recount_marketplace_brands(keys, 1000, false);
  -- A brand that another job held was skipped: count it in the next run.
  insert into api_private.brand_count_queue(brand_key)
  select b.brand_key from public.marketplace_brands b
  where b.brand_key = any (keys) and b.product_count is distinct from (select count(*) from public.marketplace_listings l
    where l.brand_key = b.brand_key and l.status = 'active' and l.duplicate_of_id is null);
  return result || jsonb_build_object('queued', cardinality(keys));
end;
$function$;
revoke all on function api_private.run_brand_product_counts(integer) from public, anon, authenticated;

-- Errors that follow from our own rows. No source can confirm or refute them, so
-- "no source found" is not a reason to close them.
create or replace function api_private.review_case_is_proven_error(p_case_id uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select exists (
    select 1 from public.admin_review_cases c cross join lateral jsonb_array_elements(c.members) m
    left join public.entity_quality_findings f
      on f.id = case when m->>'queue_type' = 'business-quality' then (m#>>'{meta,finding_id}')::bigint end
    left join public.event_quality_issues i
      on i.id = case when m->>'queue_type' = 'event-quality' then (m->>'id')::uuid end
    where c.id = p_case_id
      and ((f.state = 'fail' and f.reason_code in ('product_count_drift', 'no_active_products'))
        or (i.status = 'open' and i.issue_code = 'DESCRIPTION_HTML')))
$function$;
revoke all on function api_private.review_case_is_proven_error(uuid) from public, anon, authenticated;

-- Live definitions are patched, not restated: each anchor must occur exactly once.
-- functiondef-assert-ok: anchors are counted in the exact text replace() rewrites; "already patched" checks strip comments
do $patch$
declare
  src text;
  first integer;
  last integer;
  anchor text;
begin
  src := pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
  if position('review_case_is_proven_error' in regexp_replace(src, '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    anchor := 'and not (wl.source_keys && human_only)';
    if (length(src) - length(replace(src, anchor, ''))) / length(anchor) <> 1 then
      raise exception 'run_review_default_deny changed: anchor not found once';
    end if;
    execute replace(src, anchor, anchor || E'\n   and not api_private.review_case_is_proven_error(wl.id)');
  end if;

  src := pg_get_functiondef('public.repair_admin_review_mechanical(integer,boolean)'::regprocedure);
  if position('recount_marketplace_brands' in regexp_replace(src, '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    first := position(' for r in select b.id,b.product_count' in src);
    last := position(' end loop;' in substr(src, greatest(first, 1)));
    if first = 0 or last = 0 then
      raise exception 'repair_admin_review_mechanical changed: count loop not found';
    end if;
    execute left(src, first - 1)
      || E' v_counts:=(api_private.recount_marketplace_brands(null,p_batch,p_dry_run)->>''changed'')::integer;'
      || substr(src, first + last - 1 + length(' end loop;'));
  end if;

  src := pg_get_functiondef('public.marketplace_register_brands()'::regprocedure);
  anchor := E'WHERE status = ''active''\n';
  if position('duplicate_of_id' in regexp_replace(src, '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    if (length(src) - length(replace(src, anchor, ''))) / length(anchor) <> 1 then
      raise exception 'marketplace_register_brands changed: anchor not found once';
    end if;
    execute replace(src, anchor, E'WHERE status = ''active'' AND duplicate_of_id IS NULL\n');
  end if;
end;
$patch$;

-- A busy listings table must not block the deploy, nor the deploy the shop.
do $triggers$
begin
  for attempt in 1..20 loop
    begin
      perform set_config('lock_timeout', '2s', true);
      drop trigger if exists zz_brand_count_ins on public.marketplace_listings;
      drop trigger if exists zz_brand_count_upd on public.marketplace_listings;
      drop trigger if exists zz_brand_count_del on public.marketplace_listings;
      create trigger zz_brand_count_ins after insert on public.marketplace_listings for each row
        when (new.status = 'active' and new.duplicate_of_id is null)
        execute function api_private.queue_brand_count();
      create trigger zz_brand_count_upd after update on public.marketplace_listings for each row
        when (old.status is distinct from new.status or old.duplicate_of_id is distinct from new.duplicate_of_id
          or old.brand is distinct from new.brand)
        execute function api_private.queue_brand_count();
      create trigger zz_brand_count_del after delete on public.marketplace_listings for each row
        when (old.status = 'active' and old.duplicate_of_id is null)
        execute function api_private.queue_brand_count();
      exit;
    exception when lock_not_available then
      if attempt = 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
  perform set_config('lock_timeout', '10s', true);
end;
$triggers$;
drop trigger if exists zz_brand_count on public.marketplace_brands;
create trigger zz_brand_count after insert or update of brand_key on public.marketplace_brands for each row
  execute function api_private.queue_brand_count();

insert into public.admin_automations(slug, name, description, managed_by, enabled, trigger, schedule, action, lifecycle_state)
values ('brand_product_counts', 'Brand product counts',
  'Recounts the active products of every brand whose listings changed. Merged duplicates do not count.',
  'system', true, '{"type":"schedule"}', '*/2 * * * *',
  jsonb_build_object('type', 'cron', 'jobname', 'brand_product_counts', 'fn', 'api_private.run_brand_product_counts',
    'command', 'select api_private.run_brand_product_counts();'), 'active')
on conflict (slug) do update set name = excluded.name, description = excluded.description,
  schedule = excluded.schedule, action = excluded.action, updated_at = now();
select cron.schedule('brand_product_counts', schedule,
  public.admin_automation_effective_command(slug, action->>'command'))
from public.admin_automations where slug = 'brand_product_counts' and enabled;

do $backfill$
declare
  result jsonb;
  open_drift integer;
begin
  perform set_config('app.actor', 'migration:brand_product_counts_follow_listings', true);
  for i in 1..20 loop
    result := api_private.recount_marketplace_brands(null, 500, false);
    exit when (result->>'changed')::integer = 0 and (result->>'rechecked')::integer = 0;
  end loop;
  -- Closed automatically although it is still true: open again.
  update public.entity_quality_findings set waived_at = null, waived_by = null, waiver_note = null, checked_at = now()
  where entity_type = 'marketplace_brand' and state = 'fail' and waived_by is null
    and waiver_note like 'Default deny:%' and reason_code in ('product_count_drift', 'no_active_products');
  select count(*) into open_drift from public.marketplace_brands b
  where b.product_count is distinct from (select count(*) from public.marketplace_listings l
    where l.brand_key = b.brand_key and l.status = 'active' and l.duplicate_of_id is null);
  -- Rows another job holds right now follow with the next repair run.
  if open_drift > 25 then raise exception '% brand counters are still wrong', open_drift; end if;
end;
$backfill$;
