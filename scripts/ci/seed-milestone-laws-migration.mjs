import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

// Safety-gated milestones can be absent from the anonymous snapshot. Supply
// missing dependencies locally, leaving the historical migration to fill its
// own text and sources and prove its original postconditions.
export function milestoneLawsMigrationSeedSql(databaseUrl) {
  assertLocalDatabase(databaseUrl);
  const slugs = [
    'trans-deutschland-2024-11-01',
    'irak-anti-lgbt-2024-04-27',
    'ghana-family-values-2024-02-28',
    'uganda-anti-homosexuality-2023-05-30',
    'russland-lgbt-extremismus-2023-11-30',
    'russland-propaganda-2013-06-30',
    'indonesien-kuhp-2022-12-06',
    'ungarn-anti-lgbt-gesetz-2021-06-15',
    'ungarn-trans-anerkennung-2020-05-19',
    'trans-norwegen-2016-07-01',
    'trans-irland-2015-07-15',
    'trans-argentinien-2012-05-24',
    'trans-uk-2005-04-04',
    'nigeria-ssmpa-2014-01-07',
  ];
  return `begin;
set local session_replication_role='replica';
insert into public.milestones(slug,title,date,status,safety_gated,seo_indexable)
select slug,'CI synthetic milestone dependency',right(slug,10)::date,'draft',true,false
from unnest(array[${slugs.map((slug) => `'${slug}'`).join(',')}]) slug
on conflict(slug) do nothing;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(milestoneLawsMigrationSeedSql(process.env.DB_URL) + '\n');
}
