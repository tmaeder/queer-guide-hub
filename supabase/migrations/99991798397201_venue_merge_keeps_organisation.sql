-- A venue merge must not cut the surviving venue off from its organisation.
--
-- _venue_merge_core moved events, sources, reviews and more, but not
-- organization_id. When only the merged row was linked, the organisation was
-- left without a visible venue. reconcile_merged_venue_business_spines does not
-- cover this: it needs an organisation on both sides.
--
-- 1. The survivor takes over the link if it has none; the audit records it, and
--    unmerge_venues gives it back.
-- 2. Organisations whose only venue was merged away are linked again, where name
--    and distance confirm that it is the same place. Profiles that also hold
--    other venues are left alone: several of them collected unrelated venues
--    and need splitting, not another link.
-- 3. Kai Boy Bar is recorded as closed: travelgay.com and rainbowindex.com both
--    list it as closed.

set local lock_timeout = '15s';

do $patch$
declare
  src text;
  part record;
begin
  for part in select * from (values
    ('public._venue_merge_core(uuid,uuid,uuid)',
     $a$v_had_redirect boolean := false; v_prior_redirect uuid;$a$,
     $b$v_had_redirect boolean := false; v_prior_redirect uuid;
  v_linked_org uuid; v_primary_moved boolean := false;$b$),
    ('public._venue_merge_core(uuid,uuid,uuid)',
     $a$  insert into public.venue_merge_audit (keep_id, drop_id, actor, reparented, details)$a$,
     $b$  update public.venues k set organization_id = o.id
  from public.venues d join public.organizations o on o.id = d.organization_id and o.duplicate_of_id is null
  where k.id = p_keep_id and d.id = p_drop_id and k.organization_id is null
  returning o.id into v_linked_org;
  if v_linked_org is not null then
    update public.organizations set primary_venue_id = p_keep_id
    where id = v_linked_org and primary_venue_id = p_drop_id;
    v_primary_moved := found;
  end if;

  insert into public.venue_merge_audit (keep_id, drop_id, actor, reparented, details)$b$),
    ('public._venue_merge_core(uuid,uuid,uuid)',
     $a$'slug_redirect_prior_venue_id', v_prior_redirect))$a$,
     $b$'slug_redirect_prior_venue_id', v_prior_redirect,
              'linked_organization_id', v_linked_org,
              'primary_venue_moved', v_primary_moved))$b$),
    ('api_private.unmerge_venues(uuid,boolean)',
     $a$    v_restored := true;$a$,
     $b$    if a.details->>'linked_organization_id' is not null then
      if (a.details->>'primary_venue_moved')::boolean then
        update public.organizations set primary_venue_id = a.drop_id
        where id = (a.details->>'linked_organization_id')::uuid and primary_venue_id = a.keep_id;
      end if;
      update public.venues set organization_id = null
      where id = a.keep_id and organization_id = (a.details->>'linked_organization_id')::uuid;
    end if;

    v_restored := true;$b$)
  ) p(fn, old_text, new_text) loop
    src := pg_get_functiondef(part.fn::regprocedure);
    if position(part.new_text in src) > 0 then continue; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
    if (length(src) - length(replace(src, part.old_text, ''))) / length(part.old_text) <> 1 then
      raise exception 'Expected exactly one match in %: %', part.fn, left(part.old_text, 60);
    end if;
    execute replace(src, part.old_text, part.new_text);
  end loop;
end
$patch$;

do $repair$
declare
  linked int;
begin
  perform set_config('app.actor', 'migration:venue_merge_keeps_organisation', true);
  create temp table relink on commit drop as
  with merged as (
    select o.id as org_id, o.name as org_name, m.name as merged_name, s.id as survivor_id,
      s.organization_id as survivor_org, s.city_id = m.city_id as same_city,
      coalesce(s.country_id = o.country_id, true) as same_country,
      public.haversine_m(m.latitude::numeric, m.longitude::numeric, s.latitude::numeric, s.longitude::numeric) as metres
    from public.organizations o
    join public.venues m on m.organization_id = o.id
    join public.venues s on s.id = m.duplicate_of_id and s.duplicate_of_id is null
      and s.review_status is distinct from 'archived'
    where o.duplicate_of_id is null and o.status = 'active'
      and not exists (select 1 from public.venues x where x.organization_id = o.id and x.duplicate_of_id is null)
  )
  select org_id, min(survivor_id::text)::uuid as survivor_id
  from merged group by org_id
  having count(distinct survivor_id) = 1 and bool_and(survivor_org is null) and bool_and(same_country)
    and bool_or(lower(btrim(org_name)) = lower(btrim(merged_name)))
    and bool_or(metres <= 500 or (same_city and coalesce(metres, 0) <= 5000));
  delete from relink a using relink b where a.survivor_id = b.survivor_id and a.org_id <> b.org_id;

  update public.venues v set organization_id = r.org_id
  from relink r where v.id = r.survivor_id and v.organization_id is null;
  get diagnostics linked = row_count;
  update public.organizations o set primary_venue_id = r.survivor_id
  from relink r, public.venues d
  where o.id = r.org_id and d.id = o.primary_venue_id and d.duplicate_of_id = r.survivor_id;
  raise notice 'linked % venues to their organisation again', linked;

  update public.venues set closure_status = 'permanently_closed',
    closure_source = 'https://www.travelgay.com/venue/kai-boy-bar'
  where slug = 'kai-boy-bar' and closure_status = 'open';
end
$repair$;
