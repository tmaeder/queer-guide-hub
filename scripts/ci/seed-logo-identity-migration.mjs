import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

// The capped snapshot can omit the chain rows counted by the historical
// migration. Supply synthetic controls locally; the migration must preserve them.
export function logoIdentityMigrationSeedSql(databaseUrl) {
  assertLocalDatabase(databaseUrl);
  return `begin;
set local session_replication_role='replica';
insert into public.venues(id,name,slug,address,city,country,category,website,logo_url)
select md5('ci-logo-identity-chain-'||n)::uuid,
 'CI synthetic Marriott chain '||n,'ci-logo-identity-chain-'||n,
 'CI synthetic address','CI synthetic city','US','hotel',
 'https://www.marriott.com/ci-logo-identity/'||n,
 'https://example.invalid/ci-logo-identity/marriott.svg'
from generate_series(1,50) n
on conflict(id) do nothing;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(logoIdentityMigrationSeedSql(process.env.DB_URL) + '\n');
}
