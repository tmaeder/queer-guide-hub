-- Entity emails are backend-only.
--
-- venues.email / venues.email_lower / organizations.email / hotels.email were readable by
-- anon and authenticated through PostgREST (`GET /rest/v1/venues?select=email`), even
-- after PR #7736 stopped rendering them. RLS filters ROWS, not columns, so the only way to
-- hide a column is the column ACL: revoke the table-level SELECT and grant SELECT on every
-- other column (the profiles precedent, 20510101100000 / 20540101100000).
--
-- Readers that keep working:
--   * service_role (edge functions, pipelines, workers) — untouched.
--   * SECURITY DEFINER RPCs (CMS organisation editor, CRM, claim flows) — run as owner.
--   * staff UI reads the address through public.admin_entity_email(table, id).
--   * INSERT/UPDATE stay table-level, so the CMS can still WRITE email.
--
-- What this migration also has to fix, because a column grant breaks every reader that
-- touches the column, including the ones that only select `*` or a whole row:
--   * venue_catalog_public (security_invoker view, anon-readable) selected email.
--   * search_events (invoker, the /events list) built 'email' into its venue object.
--   * list_organizations_by_tags, venues(cities), venues(queer_villages) select `*`.
--   * list_organizations, list_testing_sites, organization_venues, get_venues_by_tag and
--     get_organization are DEFINER underneath and returned email to anyone — they now
--     strip it.
--
-- New columns: a column added to these tables later is NOT covered by a column grant, so
-- anon would get 42501 on any select naming it. The event trigger below re-applies the
-- grant after every ALTER TABLE / GRANT / REVOKE, which also undoes a blanket
-- `GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon` (how profiles leaked before).
-- Sentinel: public.entity_email_exposure(), checked by scripts/check-entity-email-grants.mjs.

-- 1. Which columns the API roles may read ---------------------------------------------
create or replace function api_private.entity_public_columns(p_table regclass)
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}')
    from pg_catalog.pg_attribute a
   where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('email', 'email_lower');
$$;

-- 2. Idempotent enforcement ------------------------------------------------------------
create or replace function api_private.enforce_entity_email_grants()
returns void
language plpgsql
set search_path = ''
as $$
declare
  t regclass;
  cols text;
  ok boolean;
begin
  foreach t in array array['public.venues'::regclass, 'public.organizations'::regclass, 'public.hotels'::regclass] loop
    select not exists (
             select 1 from pg_catalog.pg_class c cross join lateral pg_catalog.aclexplode(c.relacl) x
              where c.oid = t and x.privilege_type = 'SELECT'
                and x.grantee in (0, 'anon'::regrole, 'authenticated'::regrole))
       and not exists (
             select 1 from pg_catalog.pg_attribute a
              where a.attrelid = t and a.attnum > 0 and not a.attisdropped
                and a.attname::text <> all (api_private.entity_public_columns(t))
                and (pg_catalog.has_column_privilege('anon', t, a.attname, 'SELECT')
                  or pg_catalog.has_column_privilege('authenticated', t, a.attname, 'SELECT')))
       and not exists (
             select 1 from unnest(api_private.entity_public_columns(t)) col
              where not pg_catalog.has_column_privilege('anon', t, col, 'SELECT')
                 or not pg_catalog.has_column_privilege('authenticated', t, col, 'SELECT'))
      into ok;
    continue when ok;

    select string_agg(quote_ident(col), ', ') into cols from unnest(api_private.entity_public_columns(t)) col;
    execute format('revoke select on %s from public, anon, authenticated', t);
    execute format('grant select (%s) on %s to anon, authenticated', cols, t);
  end loop;
end;
$$;

revoke all on function api_private.enforce_entity_email_grants() from public, anon, authenticated;
revoke all on function api_private.entity_public_columns(regclass) from public, anon, authenticated;

select api_private.enforce_entity_email_grants();

-- 3. Re-apply after any DDL that could undo it ---------------------------------------
create or replace function api_private.entity_email_grant_guard()
returns event_trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.entity_email_grant_guard', true), '') = 'on' then
    return;  -- our own GRANT/REVOKE
  end if;
  perform set_config('app.entity_email_grant_guard', 'on', true);
  perform api_private.enforce_entity_email_grants();
  perform set_config('app.entity_email_grant_guard', '', true);
exception when others then
  -- Never block unrelated DDL. A miss is caught by entity_email_exposure().
  perform set_config('app.entity_email_grant_guard', '', true);
  raise warning 'entity_email_grant_guard: %', sqlerrm;
end;
$$;

drop event trigger if exists entity_email_grant_guard;
create event trigger entity_email_grant_guard
  on ddl_command_end
  when tag in ('ALTER TABLE', 'GRANT', 'REVOKE')
  execute function api_private.entity_email_grant_guard();

-- 4. venue_catalog_public without the email columns -------------------------------------
-- A column cannot be dropped from a view in place, so the view is recreated. Functions
-- typed on its row (the computed relationship cities(venue_catalog_public)) are dropped
-- and recreated with their ACLs.
do $$
declare
  def text := pg_get_viewdef('public.venue_catalog_public'::regclass);
  n int;
  f record;
  saved jsonb := '[]';
  g record;
begin
  n := (length(def) - length(replace(def, E'    v.email,\n', ''))) / length(E'    v.email,\n');
  if n <> 1 then raise exception 'venue_catalog_public: expected one v.email line, found %', n; end if;
  def := replace(def, E'    v.email,\n', '');
  n := (length(def) - length(replace(def, E'    v.email_lower,\n', ''))) / length(E'    v.email_lower,\n');
  if n <> 1 then raise exception 'venue_catalog_public: expected one v.email_lower line, found %', n; end if;
  def := replace(def, E'    v.email_lower,\n', '');

  for f in
    select distinct p.oid, p.oid::regprocedure::text sig, pg_get_functiondef(p.oid) src, p.proacl
      from pg_depend d join pg_proc p on p.oid = d.objid
     where d.classid = 'pg_proc'::regclass
       and d.refobjid in (select reltype from pg_class where oid = 'public.venue_catalog_public'::regclass)
  loop
    saved := saved || jsonb_build_object('sig', f.sig, 'src', f.src, 'acl', f.proacl::text[]);
    execute 'drop function ' || f.sig;
  end loop;

  drop view public.venue_catalog_public;
  execute 'create view public.venue_catalog_public with (security_invoker = true) as ' || def;
  revoke all on public.venue_catalog_public from public, anon, authenticated;
  grant select on public.venue_catalog_public to anon, authenticated, service_role;

  for f in select * from jsonb_to_recordset(saved) as x(sig text, src text, acl text[]) loop
    execute f.src;
    continue when f.acl is null;  -- default ACL, which CREATE already restored
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    for g in select a.grantee, a.privilege_type from unnest(f.acl::aclitem[]) i cross join lateral aclexplode(array[i]) a loop
      execute format('grant %s on function %s to %s', g.privilege_type, f.sig,
                     case when g.grantee = 0 then 'public' else quote_ident(g.grantee::regrole::text) end);
    end loop;
  end loop;
end $$;

-- 5. search_events: no email in the venue object -----------------------------------------
do $$
declare
  fn regprocedure := 'public.search_events(text,text,timestamp with time zone,timestamp with time zone,text[],text[],text[],text,boolean,integer,integer,uuid,uuid)';
  src text := pg_get_functiondef(fn);
  needle text := $q$'website', v.website, 'email', v.email)$q$;
  n int := (length(src) - length(replace(src, needle, ''))) / length(needle);
begin
  if n <> 1 then raise exception 'search_events: expected one email key, found %', n; end if;
  execute replace(src, needle, $q$'website', v.website)$q$);
end $$;

-- 6. get_organization (definer, anon) returned the whole row ------------------------------
do $$
declare
  fn regprocedure := 'api_private.get_organization(text)';
  src text := pg_get_functiondef(fn);
  needle text := 'select to_jsonb(o) ||';
  n int := (length(src) - length(replace(src, needle, ''))) / length(needle);
begin
  if n <> 1 then raise exception 'get_organization: expected one to_jsonb(o), found %', n; end if;
  execute replace(src, needle, $q$select (to_jsonb(o) - 'email') ||$q$);
end $$;

-- 7. Public wrappers over DEFINER functions: strip email from each row --------------------
create or replace function public.list_organizations(p_role text default null::text, p_q text default null::text, p_country_id uuid default null::uuid, p_limit integer default 60, p_offset integer default 0, p_country_code text default null::text)
 returns setof public.organizations
 language sql stable
 set search_path to ''
as $$
  select p.* from api_private.list_organizations(p_role => $1, p_q => $2, p_country_id => $3, p_limit => $4, p_offset => $5, p_country_code => $6) r
  cross join lateral pg_catalog.jsonb_populate_record(r, '{"email": null}'::jsonb) p
$$;

create or replace function public.list_testing_sites(p_country_code text default null::text, p_city_id uuid default null::uuid, p_lat double precision default null::double precision, p_lng double precision default null::double precision, p_limit integer default 24)
 returns setof public.organizations
 language sql stable
 set search_path to ''
as $$
  select p.* from api_private.list_testing_sites(p_country_code => $1, p_city_id => $2, p_lat => $3, p_lng => $4, p_limit => $5) r
  cross join lateral pg_catalog.jsonb_populate_record(r, '{"email": null}'::jsonb) p
$$;

create or replace function public.organization_venues(p_org_id uuid)
 returns setof public.venues
 language sql stable
 set search_path to ''
as $$
  select p.* from api_private.organization_venues(p_org_id => $1) r
  cross join lateral pg_catalog.jsonb_populate_record(r, '{"email": null, "email_lower": null}'::jsonb) p
$$;

create or replace function public.get_venues_by_tag(tag_values text[], max_results integer default 20)
 returns setof public.venues
 language sql stable
 set search_path to ''
as $$
  select p.* from api_private.get_venues_by_tag(tag_values => $1, max_results => $2) r
  cross join lateral pg_catalog.jsonb_populate_record(r, '{"email": null, "email_lower": null}'::jsonb) p
$$;

-- 8. INVOKER functions that selected `*`: read only the granted columns -------------------
-- The column list is taken at apply time; jsonb_populate_record fills the rest (email,
-- and any column added later) with NULL instead of failing on a row-type mismatch.
do $do$
declare
  vcols text := (select string_agg('v.' || quote_ident(c), ', ') from unnest(api_private.entity_public_columns('public.venues')) c);
  ocols text := (select string_agg('o.' || quote_ident(c), ', ') from unnest(api_private.entity_public_columns('public.organizations')) c);
begin
  execute format($f$
    create or replace function public.venues(c public.cities)
     returns setof public.venues language sql stable
     set search_path to 'pg_catalog', 'public', 'extensions', 'auth', 'storage'
    as $b$ select p.* from (select %1$s from public.venues v where v.city_id = c.id) x
           cross join lateral jsonb_populate_record(null::public.venues, to_jsonb(x)) p $b$$f$, vcols);

  execute format($f$
    create or replace function public.venues(qv public.queer_villages)
     returns setof public.venues language sql stable
     set search_path to 'pg_catalog', 'public', 'extensions', 'auth', 'storage'
    as $b$ select p.* from (select %1$s from public.venues v where v.queer_village_id = qv.id) x
           cross join lateral jsonb_populate_record(null::public.venues, to_jsonb(x)) p $b$$f$, vcols);

  execute format($f$
    create or replace function public.list_organizations_by_tags(p_tags text[], p_role text default null::text, p_limit integer default 100, p_q text default null::text, p_country_code text default null::text, p_country_id uuid default null::uuid)
     returns setof public.organizations language sql stable
     set search_path to ''
    as $b$
     select p.* from (
       select %1$s from public.organizations o where o.status='active' and o.duplicate_of_id is null
         and (o.safety_gated is false or auth.uid() is not null)
         and (p_role is null or p_role=any(o.roles))
         and (p_q is null or p_q='' or o.name ilike '%%'||p_q||'%%')
         and (p_country_id is null or o.country_id=p_country_id)
         and (p_country_code is null or p_country_code='ALL' or o.country_id=(select id from public.countries where upper(code)=upper(p_country_code) limit 1))
         and (cardinality(coalesce(p_tags,'{}'))=0 or o.tags @> p_tags)
       order by o.completeness_score desc nulls last, o.name
       limit greatest(0,least(coalesce(p_limit,100),100))
     ) x cross join lateral pg_catalog.jsonb_populate_record(null::public.organizations, pg_catalog.to_jsonb(x)) p
    $b$$f$, ocols);
end $do$;

-- 9. Readable column list for generic clients (the CMS) -----------------------------------
create or replace function public.readable_columns(p_table text)
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}')
    from pg_catalog.pg_attribute a
   where a.attrelid = pg_catalog.to_regclass('public.' || pg_catalog.quote_ident(p_table))
     and a.attnum > 0 and not a.attisdropped
     and pg_catalog.has_column_privilege(a.attrelid, a.attnum, 'SELECT');
$$;
grant execute on function public.readable_columns(text) to anon, authenticated, service_role;

-- 10. Staff read path for the address ------------------------------------------------------
create or replace function public.admin_entity_email(p_table text, p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
begin
  if not api_private.has_any_role_jwt(array['admin', 'moderator', 'editor']::public.app_role[]) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_table not in ('venues', 'organizations', 'hotels') then
    raise exception 'unsupported table %', p_table using errcode = '22023';
  end if;
  execute format('select email from public.%I where id = $1', p_table) into v using p_id;
  return v;
end;
$$;
revoke all on function public.admin_entity_email(text, uuid) from public, anon;
grant execute on function public.admin_entity_email(text, uuid) to authenticated, service_role;

-- 11. Sentinel ------------------------------------------------------------------------------
create or replace function public.entity_email_exposure()
returns table(kind text, object_name text, grantee text, detail text)
language sql
stable
security definer
set search_path = ''
as $$
  with t(rel) as (values ('public.venues'::regclass), ('public.organizations'::regclass), ('public.hotels'::regclass)),
  r(role) as (values ('anon'), ('authenticated'))
  select 'table_grant', t.rel::text, case when x.grantee = 0 then 'PUBLIC' else x.grantee::regrole::text end, 'table-level SELECT subsumes the column ACL'
    from t cross join lateral (select g.grantee from pg_catalog.pg_class c cross join lateral pg_catalog.aclexplode(c.relacl) g
                                where c.oid = t.rel and g.privilege_type = 'SELECT'
                                  and g.grantee in (0, 'anon'::regrole, 'authenticated'::regrole)) x
  union all
  select 'email_readable', t.rel::text || '.' || a.attname, r.role, 'API role can read a private column'
    from t cross join r join pg_catalog.pg_attribute a on a.attrelid = t.rel and a.attname in ('email', 'email_lower') and not a.attisdropped
   where pg_catalog.has_column_privilege(r.role, t.rel, a.attname, 'SELECT')
  union all
  select 'column_missing', t.rel::text || '.' || c, r.role, 'public column not granted: selects naming it fail with 42501'
    from t cross join r cross join lateral unnest(api_private.entity_public_columns(t.rel)) c
   where not pg_catalog.has_column_privilege(r.role, t.rel, c, 'SELECT')
  union all
  select 'definer_view', v.oid::regclass::text, r.role, 'view without security_invoker reads ' || d.refobjid::regclass::text || '.' || a.attname
    from pg_catalog.pg_depend d
    join pg_catalog.pg_rewrite rw on rw.oid = d.objid
    join pg_catalog.pg_class v on v.oid = rw.ev_class
    join pg_catalog.pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
    cross join r
   where d.refobjid in (select rel from t) and a.attname in ('email', 'email_lower')
     and v.oid not in (select rel from t)
     and not coalesce('security_invoker=true' = any(v.reloptions) or 'security_invoker=on' = any(v.reloptions), false)
     and pg_catalog.has_table_privilege(r.role, v.oid, 'SELECT')
  union all
  select 'guard_missing', 'entity_email_grant_guard', null, 'event trigger missing or disabled'
   where not exists (select 1 from pg_catalog.pg_event_trigger where evtname = 'entity_email_grant_guard' and evtenabled <> 'D');
$$;
revoke all on function public.entity_email_exposure() from public, anon, authenticated;
grant execute on function public.entity_email_exposure() to service_role;

-- 12. Postconditions -----------------------------------------------------------------------
do $$
declare
  bad int;
begin
  select count(*) into bad from public.entity_email_exposure();
  if bad <> 0 then raise exception 'entity email lockdown: % exposure rows remain', bad; end if;
  if pg_catalog.has_column_privilege('anon', 'public.venues', 'email', 'SELECT')
     or pg_catalog.has_column_privilege('authenticated', 'public.organizations', 'email', 'SELECT')
     or pg_catalog.has_column_privilege('anon', 'public.hotels', 'email', 'SELECT') then
    raise exception 'entity email lockdown: email still readable';
  end if;
  if not pg_catalog.has_column_privilege('anon', 'public.venues', 'name', 'SELECT') then
    raise exception 'entity email lockdown: public columns no longer readable';
  end if;
end $$;
