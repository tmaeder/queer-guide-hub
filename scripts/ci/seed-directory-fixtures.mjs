import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

// Anonymous snapshots can omit directory pages under review. Recreate only
// synthetic route controls, without copying held data or changing public RLS.
export function directoryFixtureSql(url) {
  assertLocalDatabase(url);
  return `begin;
set local session_replication_role='replica';
insert into public.organizations(id,name,slug,status,website,website_domain,address,description,editorial_long)
select id::uuid,name,slug,'active','https://'||domain,domain,'Synthetic CI address','CI organization profile','Synthetic details for the separate About section.'
from (values
 ('00000000-0000-4000-a000-000000004601','DeMask','demask','demask.com'),
 ('00000000-0000-4000-a000-000000004602','CI shop','supergayunderwear','supergayunderwear.com')
) f(id,name,slug,domain)
where not exists(select from public.organizations o where o.slug=f.slug);

insert into public.venues(id,name,slug,category,review_status,address,description,website,organization_id,city_id,country_id)
select f.id::uuid,f.name,f.slug,'bar','approved','Synthetic CI address','CI venue profile',
 f.website,o.id,c.id,c.country_id
from (values
 ('00000000-0000-4000-a000-000000004611','Scum & Villainy Cantina','scum-and-villainy-cantina','https://cantina.example.test'),
 ('00000000-0000-4000-a000-000000004612','Demask','demask','https://demask.com'),
 ('00000000-0000-4000-a000-000000004613','Lehighton','lehighton',null),
 ('00000000-0000-4000-a000-000000004614','Le Mistral','le-mistral','https://mistral.example.test')
) f(id,name,slug,website)
left join public.organizations o on f.slug='demask' and o.slug=f.slug
cross join (select id,country_id from public.cities where country_id is not null
 order by (slug='los-angeles') desc, id limit 1) c
where not exists(select from public.venues v where v.slug=f.slug);

-- The offscreen discovery checks need a visible hero before either rail enters the viewport.
insert into public.venues(id,name,slug,category,review_status,address,is_featured,data_source,images,city_id,country_id)
select '00000000-0000-4000-a000-000000004615','CI featured venue','ci-featured-venue',
 'bar','approved','Synthetic CI address',true,'manual',array['https://queer.guide/images/logo.png'],id,country_id
from public.cities where country_id is not null order by id limit 1
on conflict(id) do nothing;

update public.organizations set primary_venue_id=(select id from public.venues where slug='demask')
where id='00000000-0000-4000-a000-000000004601' and slug='demask';
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(directoryFixtureSql(process.env.DB_URL) + '\n');
}
