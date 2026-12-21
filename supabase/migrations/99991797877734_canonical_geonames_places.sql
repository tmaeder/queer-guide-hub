-- GeoNames CC BY 4.0. Preserve canonical city UUIDs and existing relationships.
create table public.geonames_places (
  id integer primary key check (id>0),
  name text not null,
  ascii_name text not null,
  alternate_names text[] not null default '{}',
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  admin1 text,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  population bigint not null check (population>=1000)
);
alter table public.geonames_places enable row level security;
revoke all on public.geonames_places from public,anon,authenticated;
grant select on public.geonames_places to anon,authenticated;
grant select,insert,update on public.geonames_places to service_role;
create policy geonames_places_read on public.geonames_places for select to anon,authenticated using (true);
create policy geonames_places_operator on public.geonames_places for all to service_role using (true) with check (true);

create function api_private.geonames_alias_keys(p_names text[])
returns text[] language sql immutable set search_path='' as $$
  select array(select distinct lower(btrim(n)) from unnest(p_names) n where btrim(n)<>'');
$$;
create index geonames_places_country_idx on public.geonames_places(country_code);
create index geonames_places_alias_idx on public.geonames_places
  using gin (api_private.geonames_alias_keys(array[name,ascii_name]||alternate_names));
create index geonames_places_ascii_trgm_idx on public.geonames_places using gin (lower(ascii_name) extensions.gin_trgm_ops);

alter table public.cities add column geonames_id integer references public.geonames_places(id);
create unique index cities_canonical_geonames_id_idx on public.cities(geonames_id)
  where geonames_id is not null and duplicate_of_id is null;

alter table public.events
  add column city_raw text,add column city_place_id integer references public.geonames_places(id);
alter table public.venues
  add column city_raw text,add column city_place_id integer references public.geonames_places(id);
alter table public.organizations
  add column city_raw text,add column city_place_id integer references public.geonames_places(id);
alter table public.marketplace_brands
  add column city_place_id integer references public.geonames_places(id);

create function api_private.sync_content_geonames_place()
returns trigger language plpgsql set search_path='' as $$
declare
  payload jsonb := to_jsonb(new);
  city_name text;
  place_id integer;
  canonical_country_id uuid;
  country_name text;
  canonical_city_id uuid;
begin
  if tg_table_name='marketplace_brands' then
    select o.city_id into canonical_city_id from public.organizations o where o.id=new.organization_id;
  else
    canonical_city_id := new.city_id;
  end if;

  select c.geonames_id,coalesce(nullif(c.name_en,''),c.name),c.country_id,k.name
  into place_id,city_name,canonical_country_id,country_name
  from public.cities c join public.countries k on k.id=c.country_id where c.id=canonical_city_id and c.duplicate_of_id is null;
  new.city_place_id := place_id;

  if payload ? 'city_raw' then
    if tg_op='INSERT' or payload->>'city' is distinct from to_jsonb(old)->>'city'
       or canonical_city_id is distinct from (to_jsonb(old)->>'city_id')::uuid then
      new.city_raw := coalesce(nullif(btrim(payload->>'city'),''),city_name);
    elsif new.city_raw is null then
      new.city_raw := coalesce(nullif(btrim(payload->>'city'),''),city_name);
    end if;
  end if;

  if place_id is not null then
    if payload ? 'city' then
      new := jsonb_populate_record(new,jsonb_build_object('city',city_name));
    end if;
    if payload ? 'country_id' then
      new := jsonb_populate_record(new,jsonb_build_object('country_id',canonical_country_id));
    end if;
    if payload ? 'country' then
      new := jsonb_populate_record(new,jsonb_build_object('country',country_name));
    end if;
  end if;

  return new;
end;
$$;

create trigger zzzzzzzzzzzz_content_geonames_place before insert or update of city_id,city,city_place_id,country_id
  on public.events for each row execute function api_private.sync_content_geonames_place();
create trigger zzzzzzzzzzzz_content_geonames_place before insert or update of city_id,city,city_place_id,country_id
  on public.venues for each row execute function api_private.sync_content_geonames_place();
create trigger zzzzzzzzzzzz_content_geonames_place before insert or update of city_id,city_place_id,country_id
  on public.organizations for each row execute function api_private.sync_content_geonames_place();
create trigger zzzzzzzzzzzz_content_geonames_place before insert or update of organization_id,city_place_id
  on public.marketplace_brands for each row execute function api_private.sync_content_geonames_place();

-- Use equality/aliases first. Keep ties and fuzzy matches in the report for review.
create function public.preview_city_geonames(p_after uuid default null,p_limit integer default 50)
returns table(city_id uuid,city_name text,country_code text,geonames_id integer,place_name text,method text,confidence real)
language sql stable set search_path='' as $$
  with batch as materialized (
    select c.id,c.name,lower(btrim(coalesce(nullif(c.name_en,''),c.name))) as name_key,k.code
    from public.cities c join public.countries k on c.country_id=k.id
    where c.duplicate_of_id is null and c.geonames_id is null and (p_after is null or c.id>p_after)
    order by c.id limit greatest(1,least(coalesce(p_limit,50),100))
  )
  select b.id,b.name,b.code,p.id,p.name,p.method,p.confidence
  from batch b
  left join lateral (
    select hits.* from (
      select g.id,g.name,case when b.name_key=any(array[lower(g.name),lower(g.ascii_name)]) then 'exact' else 'alias' end as method,
             1::real as confidence
      from public.geonames_places g where g.country_code=b.code
        and api_private.geonames_alias_keys(array[g.name,g.ascii_name]||g.alternate_names) @> array[b.name_key]
      order by method desc,g.id limit 5
    ) hits
    union all
    select fuzzy.* from (
      select g.id,g.name,'fuzzy' as method,extensions.similarity(b.name_key,lower(g.ascii_name)) as confidence
      from public.geonames_places g where g.country_code=b.code and lower(g.ascii_name) operator(extensions.%) b.name_key
        and not exists (
          select 1 from public.geonames_places exact where exact.country_code=b.code
          and api_private.geonames_alias_keys(array[exact.name,exact.ascii_name]||exact.alternate_names) @> array[b.name_key]
        )
      order by confidence desc,g.id limit 3
    ) fuzzy
  ) p on true;
$$;

create function public.bind_city_geonames(
  p_city_id uuid,p_expected_name text,p_geonames_id integer,p_apply boolean default false
)
returns boolean language plpgsql set search_path='' as $$
begin
  if p_apply is distinct from true then return false; end if;
  update public.cities c set geonames_id=p_geonames_id
  from public.countries k,public.geonames_places p
  where c.id=p_city_id and c.name=p_expected_name and c.duplicate_of_id is null
    and c.geonames_id is null and c.country_id=k.id and p.id=p_geonames_id and p.country_code=k.code;
  return found;
end;
$$;

revoke all on function public.preview_city_geonames(uuid,integer),public.bind_city_geonames(uuid,text,integer,boolean)
  from public,anon,authenticated;
grant execute on function public.preview_city_geonames(uuid,integer),public.bind_city_geonames(uuid,text,integer,boolean)
  to service_role;

create function public.apply_canonical_content_city(
  p_table text,p_record_id uuid,p_previous_city_id uuid,p_city_id uuid,p_apply boolean default false
)
returns boolean language plpgsql set search_path='' as $$
declare
  place public.cities%rowtype;
  changed integer;
begin
  if p_apply is distinct from true then return false; end if;
  if p_table is null or p_table not in ('events','venues','organizations') then
    raise exception 'Unknown location table';
  end if;
  select * into strict place from public.cities
    where id=p_city_id and geonames_id is not null and duplicate_of_id is null;
  execute format('update public.%I set city_id=$1,country_id=$2
    where id=$3 and city_id is not distinct from $4 and (country_id is null or country_id=$2)
      and safety_gated is not true',p_table)
    using place.id,place.country_id,p_record_id,p_previous_city_id;
  get diagnostics changed = row_count;
  return changed=1;
end;
$$;
revoke all on function public.apply_canonical_content_city(text,uuid,uuid,uuid,boolean)
  from public,anon,authenticated;
grant execute on function public.apply_canonical_content_city(text,uuid,uuid,uuid,boolean) to service_role;

create function public.search_bound_geonames_cities(p_query text,p_country_id uuid default null)
returns table(id uuid,name text,country_id uuid,country_name text,country_code text,region_code text)
language sql stable set search_path='' as $$
  select c.id,coalesce(nullif(c.name_en,''),c.name),c.country_id,k.name,k.code,c.region_code
  from public.cities c join public.geonames_places g on g.id=c.geonames_id
  join public.countries k on k.id=c.country_id
  where char_length(btrim(p_query)) between 2 and 100 and c.duplicate_of_id is null
    and (p_country_id is null or c.country_id=p_country_id)
    and (api_private.geonames_alias_keys(array[g.name,g.ascii_name]||g.alternate_names) @> array[lower(btrim(p_query))]
      or lower(g.ascii_name) like replace(replace(btrim(lower(p_query)),'%',chr(92)||'%'),'_',chr(92)||'_')||'%')
  order by (lower(g.ascii_name)=lower(btrim(p_query))) desc,g.population desc,g.id
  limit 20;
$$;
revoke all on function public.search_bound_geonames_cities(text,uuid) from public,anon;
grant execute on function public.search_bound_geonames_cities(text,uuid) to authenticated;
