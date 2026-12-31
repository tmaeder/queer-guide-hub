import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminSeedSql } from './snapshot-fixtures.mjs';
import { assertDirectorySeedEnvironment } from './seed-directory-fixtures.mjs';

// Only change the fixture identities in the existing positive preflight checks;
// keep the separately authorized anonymous snapshot producer byte-identical.
export function localDirectoryAdminSeedSql(env, source = adminSeedSql()) {
  assertDirectorySeedEnvironment(env);
  const substitutions = [
    [
      "('scum-and-villainy-cantina','checkpoint-zuerich','demask','lehighton')",
      "('ci-venue-rich','ci-venue-ordinary','ci-venue-dual','ci-venue-sparse')",
    ],
    ["where slug='supergayunderwear'", "where slug='ci-organization-dual'"],
  ];
  for (const [before, after] of substitutions) {
    if (source.split(before).length !== 2)
      throw new Error('Directory preflight identity anchor changed');
    source = source.replace(before, after);
  }
  return source;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(localDirectoryAdminSeedSql(process.env) + '\n');
}
