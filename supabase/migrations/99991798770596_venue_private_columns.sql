-- Venue verification records (who checked a venue, and how) become backend-only, and the
-- public venue list follows the column rules of 99991798713605.
--
-- rpc_venues_ranked is SECURITY DEFINER and returns whole rows, so column grants do not
-- apply to it; it has to drop the private columns itself.
--
-- Same mechanism as that lockdown: entity_public_columns() names what the API roles may
-- read, the event trigger keeps the grant in step, entity_email_exposure() reports drift.
-- `verified` and `verified_at` stay readable: they say that and when, not who or how.
-- enrichment_status stays readable on purpose: admin review views are security_invoker
-- and read it as the signed-in user, so hiding it needs its own change.
set local lock_timeout = '5s';

-- 1. venue_catalog_public names the columns, so it has to lose them before the grant does.
--    Functions typed on its row are dropped and recreated with their ACLs.
do $$
declare
  def text := pg_get_viewdef('public.venue_catalog_public'::regclass);
  col text;
  line text;
  n int;
  f record;
  g record;
  saved jsonb := '[]';
begin
  foreach col in array array['verified_by', 'verification_source', 'verification_evidence'] loop
    line := E'    v.' || col || E',\n';
    n := (length(def) - length(replace(def, line, ''))) / length(line);
    if n <> 1 then raise exception 'venue_catalog_public: expected one v.% line, found %', col, n; end if;
    def := replace(def, line, '');
  end loop;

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

comment on view public.venue_catalog_public is
  'Single public venue eligibility contract. Shadow mode preserves legacy visibility; enforcement is an explicit rollout switch.';

-- 2. What the API roles may read. Only venues has the three verification columns; the
--    names are not used by organizations or hotels.
create or replace function api_private.entity_public_columns(p_table regclass)
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}')
    from pg_catalog.pg_attribute a
   where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('email', 'email_lower', 'verified_by', 'verification_source', 'verification_evidence');
$$;
revoke all on function api_private.entity_public_columns(regclass) from public, anon, authenticated;

select api_private.enforce_entity_email_grants();

-- 3. The public list: a definer function returning the whole row.
do $$
declare
  fn regprocedure := 'api_private.rpc_venues_ranked(uuid,numeric,numeric,jsonb,text,integer,integer,boolean)';
  src text := pg_get_functiondef(fn);
  needle text := 'SELECT to_jsonb(v), p.relevance';
  n int := (length(src) - length(replace(src, needle, ''))) / length(needle);
begin
  if n <> 1 then raise exception 'rpc_venues_ranked: expected one to_jsonb(v) row, found %', n; end if;
  execute replace(src, needle,
    $q$SELECT to_jsonb(v) - array['email','email_lower','verified_by','verification_source','verification_evidence']::text[], p.relevance$q$);
end $$;

-- 4. Public wrappers over DEFINER functions that return venue rows. Same bodies as in
--    99991798713605 with the verification columns added to the blanked keys.
create or replace function public.organization_venues(p_org_id uuid)
 returns setof public.venues
 language sql stable
 set search_path to ''
as $$
  select p.* from api_private.organization_venues(p_org_id => $1) r
  cross join lateral pg_catalog.jsonb_populate_record(r, '{"email": null, "email_lower": null, "verified_by": null, "verification_source": null, "verification_evidence": null}'::jsonb) p
$$;

create or replace function public.get_venues_by_tag(tag_values text[], max_results integer default 20)
 returns setof public.venues
 language sql stable
 set search_path to ''
as $$
  select p.* from api_private.get_venues_by_tag(tag_values => $1, max_results => $2) r
  cross join lateral pg_catalog.jsonb_populate_record(r, '{"email": null, "email_lower": null, "verified_by": null, "verification_source": null, "verification_evidence": null}'::jsonb) p
$$;

-- 5. The sentinel watches the new columns too, and the definer list that slipped past it.
do $$
declare
  src text := pg_get_functiondef('public.entity_email_exposure()'::regprocedure);
  cols text := $q$in ('email', 'email_lower')$q$;
  tail text := $q$select 'guard_missing'$q$;
  n int := (length(src) - length(replace(src, cols, ''))) / length(cols);
begin
  if n <> 2 then raise exception 'entity_email_exposure: expected two column lists, found %', n; end if;
  if (length(src) - length(replace(src, tail, ''))) / length(tail) <> 1 then
    raise exception 'entity_email_exposure: guard_missing arm not found';
  end if;
  src := replace(src, cols, $q$in ('email', 'email_lower', 'verified_by', 'verification_source', 'verification_evidence')$q$);
  src := replace(src, tail, $q$select 'definer_row', 'api_private.rpc_venues_ranked', 'anon', 'public venue list returns private columns'
   where exists (select 1 from pg_catalog.pg_proc p
                  where p.pronamespace = 'api_private'::regnamespace and p.proname = 'rpc_venues_ranked'
                    and (position('to_jsonb(v) - array[''email''' in p.prosrc) = 0
                      or position('to_jsonb(v),' in p.prosrc) > 0))
  union all
  select 'guard_missing'$q$);
  execute src;
end $$;

-- 6. Postconditions.
do $$
declare
  col text;
  rol text;
  bad text;
begin
  foreach col in array array['verified_by', 'verification_source', 'verification_evidence', 'email'] loop
    foreach rol in array array['anon', 'authenticated'] loop
      if has_column_privilege(rol, 'public.venues', col, 'SELECT') then
        raise exception 'venues.% is still readable by %', col, rol;
      end if;
    end loop;
  end loop;
  if not has_column_privilege('anon', 'public.venues', 'verified_at', 'SELECT')
     or not has_column_privilege('anon', 'public.venues', 'name', 'SELECT') then
    raise exception 'public venue columns are no longer readable';
  end if;
  -- guard_missing is the sentinel's job, not this file's: a database restored from a
  -- schema dump has no event triggers, and the grants above hold without it.
  select string_agg(kind || ' ' || object_name, '; ') into bad
    from public.entity_email_exposure() where kind <> 'guard_missing';
  if bad is not null then raise exception 'private column exposure remains: %', bad; end if;
end $$;

notify pgrst, 'reload schema';
