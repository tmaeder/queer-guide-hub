-- Swiss health centres with several branches: one entry per branch again.
--
-- aids.ch lists 202 centres. Branches of one provider share a name and a website (PROFA in
-- Lausanne, Vevey, Nyon ...), and the nightly duplicate check took exactly that pair for the same
-- organisation. It merged 32 branches into a branch in another city. The import only looked for
-- live rows, so it created each of them again every week until no web address was free:
-- 589 rows for 202 centres, 26 centres missing from the site (2026-12-28).
--
-- 1. Two entries with different numbers in the same directory are never paired automatically.
-- 2. The import recognises an entry that was merged and does not create it again.
-- 3. The 32 branches come back as the rows they were before the merge.
-- 4. "TEST-IN", a testing site in Zurich, is no longer rejected as a test record.
set local lock_timeout = '10s';
set local statement_timeout = '110s';

create or replace function api_private.surviving_organization(p_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
 with recursive chain as (
  select id, duplicate_of_id, 0 as hop from public.organizations where id = p_id
  union all
  select o.id, o.duplicate_of_id, c.hop + 1 from chain c join public.organizations o on o.id = c.duplicate_of_id where c.hop < 10)
 select id from chain where duplicate_of_id is null limit 1
$$;
revoke all on function api_private.surviving_organization(uuid) from public, anon, authenticated;

-- functiondef-assert-ok: every needle is a complete line of code replaced as a whole
do $patch$
declare
 src text;
 p record;
begin
 for p in select * from (values
  ('api_private.run_dedup_truth_sweep(text,text,integer)',
$a$      select id, name, city_id, website_domain, public.dedup_despace(name) dsp,
             completeness_score::numeric q, false::boolean f, created_at::timestamptz c
      from public.organizations$a$,
$b$      select id, name, city_id, website_domain, public.dedup_despace(name) dsp,
             field_provenance#>>'{source,name}' dir, field_provenance#>>'{source,external_id}' dir_no,
             completeness_score::numeric q, false::boolean f, created_at::timestamptz c
      from public.organizations$b$),
  ('api_private.run_dedup_truth_sweep(text,text,integer)',
$a$           or (a.city_id is not null and a.city_id = b.city_id))
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'group' then$a$,
$b$           or (a.city_id is not null and a.city_id = b.city_id))
    -- One directory, two numbers: two branches, however alike the names are.
      and not coalesce(a.dir = b.dir and a.dir_no <> b.dir_no, false)
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'group' then$b$),
  ('public.commit_health_service_org(jsonb)',
$a$  v_matched_ext := v_id is not null;$a$,
$b$  v_matched_ext := v_id is not null;

  -- An entry that was merged is known, not new. Its data belongs to another place than the
  -- surviving row's, so nothing is written there either.
  if v_id is null then
    select api_private.surviving_organization(o.id) into v_id
      from public.organizations o
     where o.field_provenance->'source'->>'external_id' = v_ext
       and o.field_provenance->'source'->>'name' is not distinct from v_source
     order by o.created_at limit 1;
    if v_id is not null then return v_id; end if;
  end if;$b$),
  ('api_private.import_text_issue(text,text)',
$a$'^(zz[[:space:]]|test\M|qa\M)' then$a$,
$b$'^(zz[[:space:]]|test\M(?!-in\M)|qa\M)' then$b$)
 ) v(fn, old_text, new_text)
 loop
  src := pg_get_functiondef(p.fn::regprocedure);
  if position(p.new_text in src) > 0 then continue; end if;
  if (length(src) - length(replace(src, p.old_text, ''))) / length(p.old_text) <> 1 then
   raise exception '% changed; adapt this migration', p.fn;
  end if;
  execute replace(src, p.old_text, p.new_text);
 end loop;
end $patch$;

select set_config('app.actor', 'migration:aids_ch_branch_locations', true);

do $restore$
declare
 r record;
 v_draft uuid;
begin
 for r in
  -- The first row of each branch. Only merges the nightly check made (no person behind them) into
  -- a branch with another number in another city.
  select distinct on (o.field_provenance#>>'{source,external_id}') o.id, a.id audit_id,
   o.field_provenance#>>'{source,external_id}' no
  from public.organizations o
  join public.organizations k on k.id = o.duplicate_of_id
  join public.entity_merge_audit a on a.drop_id = o.id and a.entity_type = 'organization' and a.undone_at is null
  where o.field_provenance#>>'{source,name}' = 'aids-ch' and k.field_provenance#>>'{source,name}' = 'aids-ch'
   and o.field_provenance#>>'{source,external_id}' <> k.field_provenance#>>'{source,external_id}'
   and o.city_id is distinct from k.city_id and a.actor is null and o.status = 'active'
  order by o.field_provenance#>>'{source,external_id}', o.created_at, a.created_at desc
 loop
  -- These first merges predate the record of moved rows; none of them had moved any.
  perform api_private.unmerge_entities(r.audit_id, true);
  -- This week's copy of the same branch goes into the restored row.
  select id into v_draft from public.organizations
   where duplicate_of_id is null and id <> r.id and status = 'draft'
    and field_provenance#>>'{source,name}' = 'aids-ch' and field_provenance#>>'{source,external_id}' = r.no;
  if v_draft is not null then perform public._organization_merge_core(r.id, v_draft, null); end if;
  -- Same clean-up as in aids_ch_access_tags: the old reading of "anonymous" and "walk-in".
  perform api_private.sync_service_access_tags(r.id,
   '{"managed_access_tags": ["anonymous-testing", "walk-in"], "access_tags": []}');
 end loop;
end $restore$;
