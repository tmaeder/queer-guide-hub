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
end $check$;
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
    52.52,13.405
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
update public.organizations set primary_venue_id='00000000-0000-4000-a000-000000004612'
where id='00000000-0000-4000-a000-000000004601' and slug='ci-organization-dual'
  and exists(select 1 from ci_directory_added where kind='organization' and id=public.organizations.id);
-- Exercise both sides of the 24-card page boundary without copying hotel records.
insert into public.hotels(id,name,slug,hotel_type,city,city_id,country,country_id,latitude,longitude,description,verified,lgbtq_friendly)
select ('00000000-0000-4000-a000-' || lpad((4800+n)::text,12,'0'))::uuid,
  initcap(c.slug) || ' CI Stay ' || n, 'ci-' || c.slug || '-stay-' || n,
  case when n=1 then 'resort' when n=2 then 'bnb' else 'hotel' end,
  initcap(c.slug),c.id,case when n<=6 then 'Spain' else 'Germany' end,c.country_id,
  (case when n<=6 then 27.76 else 52.52 end)+n*0.0001,case when n<=6 then -15.58 else 13.405 end,
  'Synthetic hotel for directory tests',true,true
from generate_series(1,26) n cross join public.cities c
where c.slug=case when n<=6 then 'maspalomas' else 'berlin' end and c.duplicate_of_id is null
on conflict(id) do nothing;
do $shape$
begin
  if (select count(*) from public.venues v join public.cities c on c.id=v.city_id
    join public.countries k on k.id=v.country_id and k.id=c.country_id
    where c.slug='berlin' and k.code='DE' and v.review_status='approved'
    and v.category='bar' and not v.safety_gated and not v.gated_location_private and v.duplicate_of_id is null
    and v.address='Synthetic CI address' and v.data_source='manual'
    and ((v.id='00000000-0000-4000-a000-000000004611' and v.slug='ci-venue-rich' and v.name='CI Rich Venue'
      and v.description='Synthetic CI rich profile' and v.website='https://rich.example.invalid'
      and v.hours='{"monday":{"open":"09:00","close":"17:00"}}'::jsonb and v.is_featured and v.images=array['https://rich.example.invalid/images/logo.png'] and v.organization_id is null)
    or (v.id='00000000-0000-4000-a000-000000004612' and v.slug='ci-venue-dual' and v.name='CI Dual Venue'
      and v.description='Synthetic CI dual profile' and v.website='https://dual.example.invalid' and v.organization_id='00000000-0000-4000-a000-000000004601')
    or (v.id='00000000-0000-4000-a000-000000004613' and v.slug='ci-venue-sparse' and v.name='CI Sparse Venue'
      and v.description is null and v.website is null and v.hours is null and coalesce(cardinality(v.amenities),0)=0 and v.organization_id is null)
    or (v.id='00000000-0000-4000-a000-000000004614' and v.slug='ci-venue-ordinary' and v.name='CI Ordinary Venue'
      and v.description='Synthetic CI ordinary profile' and v.website is null and v.organization_id is null)))<>4 then
    raise exception 'Synthetic venue fixture shape or identity mismatch';
  end if;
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
  if (select count(*) from public.hotels where slug like 'ci-maspalomas-stay-%' or slug like 'ci-berlin-stay-%') <> 26 then
    raise exception 'Synthetic hotels are not visible to anon';
  end if;
  if (select count(*) from public.venues where slug in ('ci-venue-rich','ci-venue-dual','ci-venue-sparse','ci-venue-ordinary'))<>4
    or not exists(select 1 from public.organizations where slug='ci-organization-dual') then
    raise exception 'Synthetic directory fixtures are not genuinely visible to anon';
  end if;
end $visible$;
reset role;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(directoryFixtureSql(process.env) + '\n');
}
