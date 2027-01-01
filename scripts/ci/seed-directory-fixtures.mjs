import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase, rejectRemoteEnvironment } from './local-test-backend.mjs';

export function assertDirectorySeedEnvironment(env) {
  rejectRemoteEnvironment(env);
  if (env.QG_CI_LOCAL_ONLY !== '1') throw new Error('Directory fixtures require the local marker');
  assertLocalDatabase(env.DB_URL, env.QG_CI_LOCAL_DB_PORT);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      env.CI_DIRECTORY_ADMIN_ID || '',
    )
  )
    throw new Error('Directory fixtures require the exact synthetic admin ID');
}

// No source catalogue row is copied, overwritten or reconstructed. Directory
// intake triggers remain enabled; only the normal local admin RPC admits these IDs.
export function directoryFixtureSql(env) {
  assertDirectorySeedEnvironment(env);
  const admin = env.CI_DIRECTORY_ADMIN_ID;
  return `begin;
do $check$
begin
  if not exists(select 1 from auth.users where id='${admin}' and email='ci-admin@example.test')
    or not exists(select 1 from public.user_roles where user_id='${admin}' and role='admin') then
    raise exception 'Synthetic local administrator missing';
  end if;
  if (select count(*) from public.cities c join public.countries k on k.id=c.country_id
    where c.slug='berlin' and k.code='DE' and c.shell_status='real' and c.seo_indexable and c.duplicate_of_id is null)<>1 then
    raise exception 'Exact public Berlin reference city missing';
  end if;
  if (select count(*) from public.cities c join public.countries k on k.id=c.country_id
    where c.slug='paris' and k.code='FR' and c.shell_status='real' and c.seo_indexable and c.duplicate_of_id is null)<>1 then
    raise exception 'Exact public Paris reference city missing';
  end if;
end $check$;
-- directory_admin resolves the authenticated reviewer through profiles.id.
insert into public.profiles(user_id)
select '${admin}'::uuid where not exists (select 1 from public.profiles where user_id='${admin}');
-- Capture exact new fixture IDs before normal insertion. Any prior row must
-- pass all shape and admission checks below; repeated prep does not rewrite it.
create temporary table ci_directory_added(kind text,id uuid) on commit drop;
with inserted as (
  insert into public.organizations(id,name,slug,status,website,website_domain,address,description,editorial_long,city_id,country_id)
  select '00000000-0000-4000-a000-000000004601','CI Dual Organization','ci-organization-dual','active',
    'https://dual.example.invalid','dual.example.invalid','Synthetic CI address','Synthetic CI organization profile','Synthetic CI About section.',c.id,c.country_id
  from public.cities c join public.countries k on k.id=c.country_id
  where c.slug='berlin' and k.code='DE' and c.shell_status='real' and c.seo_indexable and c.duplicate_of_id is null
  on conflict(id) do nothing returning id
) insert into ci_directory_added select 'organization',id from inserted;
with inserted as (
  insert into public.venues(id,name,slug,category,review_status,address,description,website,organization_id,city_id,country_id,hours,amenities,is_featured,data_source,images,latitude,longitude)
  select f.id::uuid,f.name,f.slug,'bar','approved','Synthetic CI address',f.description,f.website,
    case when f.slug='ci-venue-dual' then '00000000-0000-4000-a000-000000004601'::uuid else null end,
    c.id,c.country_id,f.hours::jsonb,null,f.featured,'manual',case when f.featured then array['https://rich.example.invalid/images/logo.png'] else null end,
    case when f.slug='ci-venue-rich' then 52.5200 when f.slug='ci-venue-ordinary' then 52.5210 else null end,
    case when f.slug='ci-venue-rich' then 13.4050 when f.slug='ci-venue-ordinary' then 13.4060 else null end
  from (values
    ('00000000-0000-4000-a000-000000004611','CI Rich Venue','ci-venue-rich','Synthetic CI rich profile','https://rich.example.invalid','{"monday":{"open":"09:00","close":"17:00"}}',true),
    ('00000000-0000-4000-a000-000000004612','CI Dual Venue','ci-venue-dual','Synthetic CI dual profile','https://dual.example.invalid',null,false),
    ('00000000-0000-4000-a000-000000004613','CI Sparse Venue','ci-venue-sparse',null,null,null,false),
    ('00000000-0000-4000-a000-000000004614','CI Ordinary Venue','ci-venue-ordinary','Synthetic CI ordinary profile',null,null,false)
  ) f(id,name,slug,description,website,hours,featured)
  cross join (select c.id,c.country_id from public.cities c join public.countries k on k.id=c.country_id
    where c.slug='berlin' and k.code='DE' and c.shell_status='real' and c.seo_indexable and c.duplicate_of_id is null) c
  on conflict(id) do nothing returning id
) insert into ci_directory_added select 'venue',id from inserted;
-- Fake hotels, including two disjoint pages, two real reference cities and
-- multiple types. No production lodging record or private address is copied.
-- IDs and slugs are owned by this isolated local fixture only.
with reference_cities as (
  select c.id,c.country_id,c.slug from public.cities c join public.countries k on k.id=c.country_id
  where ((c.slug='berlin' and k.code='DE') or (c.slug='paris' and k.code='FR'))
    and c.shell_status='real' and c.seo_indexable and c.duplicate_of_id is null
), spec as (
  select n,
    ('00000000-0000-4000-a100-'||lpad((4800+n)::text,12,'0'))::uuid id,
    'ci-hotel-'||lpad(n::text,2,'0') slug,
    case when n<=4 then 'berlin' else 'paris' end city_slug,
    case when n%3=1 then 'resort' when n%3=2 then 'bnb' else 'hotel' end hotel_type
  from generate_series(1,26) n
)
insert into public.hotels(id,name,slug,hotel_type,description,address,city,city_id,country,country_id,
  latitude,longitude,data_source,safety_gated,seo_indexable,closure_status)
select s.id,'CI Hotel '||lpad(s.n::text,2,'0'),s.slug,s.hotel_type,'Synthetic local CI accommodation',
  'Synthetic CI address',case when s.city_slug='berlin' then 'Berlin' else 'Paris' end,c.id,
  case when s.city_slug='berlin' then 'Germany' else 'France' end,c.country_id,
  case when s.city_slug='berlin' then 52.5200+s.n*0.0001 else 48.8566+s.n*0.0001 end,
  case when s.city_slug='berlin' then 13.4050+s.n*0.0001 else 2.3522+s.n*0.0001 end,
  'manual',false,true,'open'
from spec s join reference_cities c on c.slug=s.city_slug
on conflict(id) do nothing;
update public.organizations set primary_venue_id='00000000-0000-4000-a000-000000004612'
where id='00000000-0000-4000-a000-000000004601' and slug='ci-organization-dual'
  and exists(select 1 from ci_directory_added where kind='organization' and id=public.organizations.id);
do $shape$
begin
  if (select count(*) from public.venues v join public.cities c on c.id=v.city_id
    join public.countries k on k.id=v.country_id and k.id=c.country_id
    where c.slug='berlin' and k.code='DE' and v.review_status='approved'
    and v.category='bar' and not v.safety_gated and not v.gated_location_private and v.duplicate_of_id is null
    and v.address='Synthetic CI address' and v.data_source='manual'
    and ((v.id='00000000-0000-4000-a000-000000004611' and v.slug='ci-venue-rich' and v.name='CI Rich Venue'
      and v.latitude=52.5200 and v.longitude=13.4050 and v.description='Synthetic CI rich profile' and v.website='https://rich.example.invalid'
      and v.hours='{"monday":{"open":"09:00","close":"17:00"}}'::jsonb and v.is_featured and v.images=array['https://rich.example.invalid/images/logo.png'] and v.organization_id is null)
    or (v.id='00000000-0000-4000-a000-000000004612' and v.slug='ci-venue-dual' and v.name='CI Dual Venue'
      and v.description='Synthetic CI dual profile' and v.website='https://dual.example.invalid' and v.organization_id='00000000-0000-4000-a000-000000004601')
    or (v.id='00000000-0000-4000-a000-000000004613' and v.slug='ci-venue-sparse' and v.name='CI Sparse Venue'
      and v.description is null and v.website is null and v.hours is null and coalesce(cardinality(v.amenities),0)=0 and v.organization_id is null)
    or (v.id='00000000-0000-4000-a000-000000004614' and v.slug='ci-venue-ordinary' and v.name='CI Ordinary Venue'
      and v.latitude=52.5210 and v.longitude=13.4060 and v.description='Synthetic CI ordinary profile' and v.website is null and v.organization_id is null)))<>4 then
    raise exception 'Synthetic venue fixture shape or identity mismatch';
  end if;
  if (select count(*) from generate_series(1,26) n
    join public.hotels h on h.id=('00000000-0000-4000-a100-'||lpad((4800+n)::text,12,'0'))::uuid
    join public.cities c on c.id=h.city_id join public.countries k on k.id=h.country_id and k.id=c.country_id
    where h.slug='ci-hotel-'||lpad(n::text,2,'0') and h.name='CI Hotel '||lpad(n::text,2,'0')
      and h.hotel_type=case when n%3=1 then 'resort' when n%3=2 then 'bnb' else 'hotel' end
      and h.city=case when n<=4 then 'Berlin' else 'Paris' end
      and h.country=case when n<=4 then 'Germany' else 'France' end
      and c.slug=case when n<=4 then 'berlin' else 'paris' end
      and k.code=case when n<=4 then 'DE' else 'FR' end
      and abs(h.latitude-(case when n<=4 then 52.5200+n*0.0001 else 48.8566+n*0.0001 end))<0.0000001
      and abs(h.longitude-(case when n<=4 then 13.4050+n*0.0001 else 2.3522+n*0.0001 end))<0.0000001
      and h.data_source='manual' and h.safety_gated=false and h.seo_indexable
      and h.archived_at is null and h.duplicate_of_id is null and h.closure_status='open'
      and h.address='Synthetic CI address' and h.description='Synthetic local CI accommodation'
      and h.email is null)<>26 then raise exception 'Synthetic hotel fixture shape or identity mismatch';end if;
  if not exists(select 1 from public.organizations o join public.cities c on c.id=o.city_id
    join public.countries k on k.id=o.country_id and k.id=c.country_id
    where o.id='00000000-0000-4000-a000-000000004601' and o.slug='ci-organization-dual' and o.name='CI Dual Organization'
    and o.status='active' and not o.safety_gated and not o.gated_location_private and o.duplicate_of_id is null
    and c.slug='berlin' and k.code='DE' and o.website='https://dual.example.invalid' and o.website_domain='dual.example.invalid'
    and o.primary_venue_id='00000000-0000-4000-a000-000000004612'
    and o.editorial_long='Synthetic CI About section.') then raise exception 'Synthetic organization fixture shape or identity mismatch';end if;
  if exists(select 1 from ci_directory_added a where not exists(select 1 from api_private.directory_decisions d
    where d.kind=a.kind and d.entity_id=a.id and d.verdict='unchecked')) then raise exception 'Normal directory intake did not run';end if;
end $shape$;
select set_config('ci.directory_added',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'id',id)) from ci_directory_added),'[]')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub','${admin}')::text,true);
set local role authenticated;
select public.directory_admin(a.kind,a.id,'{"verdict":"supported","reason":"Synthetic isolated CI route control"}'::jsonb)
from jsonb_to_recordset(current_setting('ci.directory_added')::jsonb) a(kind text,id uuid);
reset role;
do $approved$
begin
  if (select count(*) from api_private.directory_decisions d
    where d.entity_id in ('00000000-0000-4000-a000-000000004601','00000000-0000-4000-a000-000000004611','00000000-0000-4000-a000-000000004612','00000000-0000-4000-a000-000000004613','00000000-0000-4000-a000-000000004614')
    and d.verdict='supported' and d.evidence->>'reason'='Synthetic isolated CI route control' and d.locked)<>5 then
    raise exception 'Synthetic directory admission incomplete';
  end if;
end $approved$;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $visible$
begin
  if (select count(*) from public.venues where slug in ('ci-venue-rich','ci-venue-dual','ci-venue-sparse','ci-venue-ordinary'))<>4
    or not exists(select 1 from public.organizations where slug='ci-organization-dual') then
    raise exception 'Synthetic directory fixtures are not genuinely visible to anon';
  end if;
  if (select count(id) from public.hotels where slug like 'ci-hotel-%')<>26
    or (select count(id) from public.hotels where slug like 'ci-hotel-%' and city='Berlin')<>4
    or (select count(id) from public.hotels where slug like 'ci-hotel-%' and hotel_type='resort')<>9
    or (select count(id) from public.venues where slug in ('ci-venue-rich','ci-venue-ordinary')
      and lat_f between 52.50 and 52.54 and lng_f between 13.39 and 13.42)<>2 then
    raise exception 'Synthetic hotel and venue map fixtures are not genuinely visible to anon';
  end if;
end $visible$;
reset role;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(directoryFixtureSql(process.env) + '\n');
}
