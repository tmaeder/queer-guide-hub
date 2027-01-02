import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inventory,
  ledger,
  heldSql,
  planMigrations,
  planEdges,
  fetchLedger,
  FROZEN_DEPLOYMENT,
  OSM_FROZEN_DEPLOYMENT,
  OSM_FROZEN_SOURCE_BLOBS,
  OSM_FROZEN_ABSENT_DESCRIPTORS,
  FROZEN_SOURCE_BLOBS,
  FROZEN_ABSENT_DESCRIPTORS,
  FROZEN_GLOBAL_CONFIG_DIGEST,
  plannedPinMatches,
  deploymentPinMatches,
  fetchPinnedDeployment,
  REVIEWED_DOCUMENTARY,
  REVIEWED,
} from './deploy-supabase-release-guard.mjs';

const H = '99991798706662',
  R = '99991798711043',
  V = '99991798716830';
const old = '20260101000000',
  high = '99991798706663',
  next = '99991798706664';
const blob = 'a'.repeat(40),
  md5 = 'b'.repeat(32),
  artifact = 'c'.repeat(64);
const file = (version, name = 'ordinary', sha = blob) => ({
  path: 'supabase/migrations/' + version + '_' + name + '.sql',
  blob: sha,
});
const held = file(
  H,
  'org_contact_crawl_and_email_sync',
  '04afc5a59065a5ec36bd842b0906dcccde27b594',
);
const a = file(old, 'ordinary', '1'.repeat(40)),
  b = file(high, 'ordinary', '2'.repeat(40));
const row = (version, name = 'ordinary', digest = md5) => ({ version, name, digest });
const stable = [a, b],
  remote = [row(old), row(high)];
const inv = inventory;
const base = {
  current: inv(stable),
  previous: inv(stable),
  successful: inv([a]),
  remote: ledger(remote, 2),
  readPendingSql: () => 'select 1;',
  reviewed: { documentary: [], priorPending: [], compatibleEdges: [] },
};
const plan = (extra = {}) => planMigrations({ ...base, ...extra });
const reason = (extra, wanted) => assert.equal(plan(extra).reason, wanted);
test('aligned history excludes future held identities', () =>
  assert.deepEqual(plan(), { ok: true, reason: 'aligned', pending: [] }));
test('ordinary genuinely new above ceiling remains eligible', () =>
  assert.deepEqual(plan({ current: inv([...stable, file(next, 'new', '3'.repeat(40))]) }), {
    ok: true,
    reason: 'ordinary_or_exact_reviewed_pending',
    pending: [next],
  }));
for (const version of [H, R, V]) {
  test('held identity in active tree ' + version, () =>
    reason(
      { current: inv([...stable, file(version, 'renamed', '9'.repeat(40))]) },
      'held_execution_identity_present',
    ),
  );
  test('held identity in ledger ' + version, () =>
    reason(
      { remote: ledger([...remote, row(version, 'renamed')], 3) },
      'held_version_already_applied',
    ),
  );
}
test('held original same blob reappears arbitrary version/name', () =>
  reason(
    { current: inv([...stable, file(next, 'renamed', held.blob)]) },
    'held_execution_identity_present',
  ));
test('held variant prior audit marker blob reappears under arbitrary name', () =>
  reason(
    {
      current: inv([...stable, file(next, 'renamed', 'ec9c606be281f2903b2883272ab55e51007b227c')]),
    },
    'held_execution_identity_present',
  ));
test('held slug under arbitrary version and changed blob', () =>
  reason(
    { current: inv([...stable, file(next, 'org_contact_crawl_and_email_sync', '4'.repeat(40))]) },
    'held_execution_identity_present',
  ));
test('held slug in remote under arbitrary version', () =>
  reason(
    { remote: ledger([...remote, row(next, 'org_contact_crawl_and_email_sync')], 3) },
    'held_name_already_applied',
  ));
test('held SQL under unrelated filename, changed audit marker', () =>
  reason(
    {
      current: inv([...stable, file(next, 'unrelated', '4'.repeat(40))]),
      readPendingSql: () =>
        "set local app.actor='migration:renamed'; select cron.schedule('org_contact_enrich','* * * * *','synthetic')",
    },
    'held_sql_scope_present',
  ));
test('held backfill-only marker under unrelated filename', () =>
  reason(
    {
      current: inv([...stable, file(next, 'unrelated', '4'.repeat(40))]),
      readPendingSql: () =>
        'update organizations o set email = v.email from venues v where v.id=o.primary_venue_id;',
    },
    'held_sql_scope_present',
  ));
test('unrelated pending source reference to frozen worker stays held', () =>
  assert.equal(heldSql("select 'venue-contact-enrich';"), true));
test('unknown pending source fails closed', () =>
  reason(
    {
      current: inv([...stable, file(next, 'unrelated', '4'.repeat(40))]),
      readPendingSql: () => {
        throw Error('missing');
      },
    },
    'pending_source_unknown',
  ));
test('prior base ordinary deletion cannot be hidden by successful-base lag', () =>
  reason({ current: inv([a]) }, 'base_migration_identity_changed'));
test('prior base migration modified at same version', () =>
  reason(
    { current: inv([a, file(high, 'ordinary', '8'.repeat(40))]) },
    'base_migration_identity_changed',
  ));
test('prior base migration filename changed with same version', () =>
  reason(
    { current: inv([a, file(high, 'different', b.blob)]) },
    'base_migration_identity_changed',
  ));
test('ordinary base migration copied to new version', () =>
  reason(
    { current: inv([...stable, file(next, 'ordinary', b.blob)]) },
    'moved_execution_identity',
  ));
test('same SQL Git rename/delete-add from base never accepted', () =>
  reason({ current: inv([a, file(next, 'ordinary', b.blob)]) }, 'base_migration_identity_changed'));
test('unknown prior pending ordinary fails closed', () => {
  const f = file(next, 'ordinary', '5'.repeat(40));
  reason(
    { current: inv([...stable, f]), previous: inv([...stable, f]) },
    'prior_or_coupled_pending_unapproved',
  );
});
test('prior pending ordinary exact reviewed identity may proceed', () => {
  const f = file(next, 'ordinary', '5'.repeat(40));
  const r = plan({
    current: inv([...stable, f]),
    previous: inv([...stable, f]),
    reviewed: {
      documentary: [],
      priorPending: [
        { ...f, version: next, scope: 'approved_prior_ordinary_no_schedule', digest: md5 },
      ],
      compatibleEdges: [],
    },
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.pending, [next]);
});
test('approved reorder moves only the exact unapplied file to its exact version', () => {
  const blob = '6'.repeat(40);
  const from = '99991700000001';
  const later = String(BigInt(next) + 1n);
  const entry = { from, to: next, name: 'ordinary', blob };
  const old = file(from, 'ordinary', blob);
  const run = (extra = {}, reorders = [entry]) =>
    plan({
      previous: inv([...stable, old]),
      current: inv([...stable, file(next, 'ordinary', blob)]),
      reviewed: { documentary: [], priorPending: [], compatibleEdges: [], reorders },
      ...extra,
    });
  assert.deepEqual(run().pending, [next]);
  const changed = 'base_migration_identity_changed';
  assert.equal(run({}, []).reason, changed);
  assert.equal(run({}, [{ ...entry, blob: '7'.repeat(40) }]).reason, changed);
  assert.equal(
    run({ current: inv([...stable, file(next, 'ordinary', '7'.repeat(40))]) }).reason,
    changed,
  );
  assert.equal(
    run({ current: inv([...stable, file(next, 'renamed', blob)]) }).reason,
    changed,
  );
  assert.equal(
    run({ current: inv([...stable, file(later, 'ordinary', blob)]) }).reason,
    changed,
  );
  // Dropping the file, or moving one that already ran, stays blocked.
  assert.equal(run({ current: inv(stable) }).reason, changed);
  for (const applied of [from, next])
    assert.equal(
      run({ remote: ledger([...remote, row(applied, 'ordinary')], remote.length + 1) }).ok,
      false,
    );
});
test('shipped reorder entries match the repository files', () => {
  for (const r of REVIEWED.reorders) {
    const path = `supabase/migrations/${r.to}_${r.name}.sql`;
    const blob = execFileSync('git', ['hash-object', path], { encoding: 'utf8' }).trim();
    assert.equal(blob, r.blob);
    assert.equal(heldSql(readFileSync(path, 'utf8')), false);
  }
});
test('prior pending approval missing digest not accepted', () => {
  const f = file(next, 'ordinary', '5'.repeat(40));
  reason(
    {
      current: inv([...stable, f]),
      previous: inv([...stable, f]),
      reviewed: {
        documentary: [],
        priorPending: [{ ...f, version: next, scope: 'approved_prior_ordinary_no_schedule' }],
        compatibleEdges: [],
      },
    },
    'prior_or_coupled_pending_unapproved',
  );
});
for (const sql of [
  "select cron.schedule('foo','* * * * *','synthetic')",
  'select cron.alter_job(1)',
  'update admin_automations set enabled=true',
  "select net.http_post('synthetic')",
])
  test('new coupled scheduler/network requires dedicated proof: ' + sql, () =>
    reason(
      { current: inv([...stable, file(next, 'other', '4'.repeat(40))]), readPendingSql: () => sql },
      'coupled_pending_requires_release_capability',
    ),
  );
test('out of order ordinary pending fails closed', () =>
  reason(
    { current: inv([...stable, file('20260102000000', 'other', '4'.repeat(40))]) },
    'out_of_order_pending',
  ));
test('whole checkout remote-only drift retained even with no changed migration', () =>
  reason(
    { remote: ledger([...remote, row('20260103000000', 'missing')], 3) },
    'remote_only_migration',
  ));
test('native version name collision rejected', () =>
  reason({ remote: ledger([row(old), row(high, 'different')], 2) }, 'applied_name_mismatch'));
test('old nameless native metadata accepted only unchanged source', () =>
  assert.equal(plan({ remote: ledger([row(old, '', null), row(high)], 2) }).ok, true));
test('exact historical added source requires independent digest receipt', () => {
  const f = file('20260102000000', 'historical', '4'.repeat(40)),
    rr = ledger([...remote, row('20260102000000', 'historical')], 3);
  const extra = { current: inv([...stable, f]), remote: rr };
  reason(extra, 'new_historical_receipt_unverified');
  assert.equal(
    plan({
      ...extra,
      reviewed: {
        documentary: [{ ...f, version: '20260102000000', digest: md5 }],
        priorPending: [],
        compatibleEdges: [],
      },
    }).ok,
    true,
  );
});
test('historical digest mismatch stays held', () => {
  const f = file('20260102000000', 'historical', '4'.repeat(40));
  reason(
    {
      current: inv([...stable, f]),
      remote: ledger([...remote, row('20260102000000', 'historical')], 3),
      reviewed: {
        documentary: [{ ...f, version: '20260102000000', digest: '8'.repeat(32) }],
        priorPending: [],
        compatibleEdges: [],
      },
    },
    'documentary_receipt_missing_or_mismatch',
  );
});
test('inventory rejects duplicate version', () =>
  assert.throws(() => inv([a, file(old, 'other')])));
test('inventory rejects malformed/unknown path', () =>
  assert.throws(() => inv([{ path: 'supabase/migrations/unsafe.sql', blob }])));
test('ledger rejects duplicate, malformed, partial, empty', () => {
  assert.throws(() => ledger([row(old), row(old)], 2));
  assert.throws(() => ledger([{ ...row(old), version: 12345678901234 }], 1));
  assert.throws(() => ledger([row(old)], 2));
  assert.throws(() => ledger([], 0));
  assert.throws(() => ledger([{ ...row(old), digest: 'unsafe' }], 1));
});
test('unknown full inventory denied', () => reason({ remote: null }, 'inventory_unknown'));
for (const state of ['unchanged', 'applied'])
  test('clean exact live pin retained rather than deployed ' + state, () =>
    assert.deepEqual(
      planEdges({
        targets: ['venue-contact-enrich', 'ordinary-edge'],
        schemaState: state,
        artifact,
        pinVerified: true,
      }),
      { allowed: ['ordinary-edge'], held: [], retained: ['venue-contact-enrich'], failRun: false },
    ),
  );
for (const state of ['blocked', 'failed', 'pending', 'unknown'])
  test('unclean schema never green with exact pin ' + state, () =>
    assert.deepEqual(
      planEdges({
        targets: ['ordinary-edge', 'venue-contact-enrich'],
        schemaState: state,
        artifact,
        pinVerified: true,
      }),
      { allowed: [], held: ['ordinary-edge'], retained: ['venue-contact-enrich'], failRun: true },
    ),
  );
test('missing or mismatched live pin cannot make selected frozen target green', () =>
  assert.deepEqual(
    planEdges({
      targets: ['venue-contact-enrich'],
      schemaState: 'unchanged',
      artifact,
      pinVerified: false,
    }),
    { allowed: [], held: ['venue-contact-enrich'], retained: [], failRun: true },
  ));
test('persistent pin required even with no frozen target selected', () =>
  assert.equal(
    planEdges({ targets: [], schemaState: 'unchanged', artifact, pinVerified: false }).failRun,
    true,
  ));
test('exact independent compatible edge may deploy while run stays red', () => {
  const reviewed = {
    compatibleEdges: [
      {
        target: 'ordinary-edge',
        artifact,
        fixtureDigest: artifact,
        kind: 'reviewed_independent_dual_schema_nonwriter',
      },
      {
        target: 'venue-contact-enrich',
        artifact,
        fixtureDigest: artifact,
        kind: 'reviewed_independent_dual_schema_nonwriter',
      },
    ],
  };
  assert.deepEqual(
    planEdges({
      targets: ['ordinary-edge', 'venue-contact-enrich'],
      schemaState: 'failed',
      artifact,
      pinVerified: true,
      reviewed,
    }),
    { allowed: ['ordinary-edge'], held: [], retained: ['venue-contact-enrich'], failRun: true },
  );
});
test('stale transitive artifact proof cannot deploy', () =>
  assert.equal(
    planEdges({
      targets: ['ordinary-edge'],
      schemaState: 'failed',
      artifact,
      pinVerified: true,
      reviewed: {
        compatibleEdges: [
          {
            target: 'ordinary-edge',
            artifact: 'd'.repeat(64),
            fixtureDigest: artifact,
            kind: 'reviewed_independent_dual_schema_nonwriter',
          },
        ],
      },
    }).allowed.length,
    0,
  ));
test('no raw caller proof flags, duplicate target or invalid target', () => {
  assert.throws(() =>
    planEdges({ targets: ['ordinary-edge', 'ordinary-edge'], artifact, schemaState: 'applied' }),
  );
  assert.throws(() => planEdges({ targets: ['../../unsafe'], artifact, schemaState: 'applied' }));
});
test('empty clean edge set succeeds with pin, blocked empty remains red', () => {
  assert.equal(
    planEdges({ targets: [], artifact, schemaState: 'unchanged', pinVerified: true }).failRun,
    false,
  );
  assert.equal(
    planEdges({ targets: [], artifact, schemaState: 'blocked', pinVerified: true }).failRun,
    true,
  );
});
const pinnedEntries = Object.entries(FROZEN_SOURCE_BLOBS).map(([path, blob]) => ({
  path,
  blob,
  type: 'blob',
  mode: '100644',
}));
test('exact intended source closure (18 worker files plus lock) matches, no unknown extras', () => {
  assert.equal(pinnedEntries.length, 19);
  assert.equal(plannedPinMatches(pinnedEntries, FROZEN_GLOBAL_CONFIG_DIGEST, true), true);
  assert.equal(
    plannedPinMatches(
      [
        ...pinnedEntries,
        { path: FROZEN_ABSENT_DESCRIPTORS[0], blob, type: 'blob', mode: '100644' },
      ],
      FROZEN_GLOBAL_CONFIG_DIGEST,
      true,
    ),
    false,
  );
});
test('any one changed/missing source path, dependency lock or mode breaks intended pin', () => {
  for (const entry of pinnedEntries) {
    assert.equal(
      plannedPinMatches(
        pinnedEntries.filter((e) => e !== entry),
        FROZEN_GLOBAL_CONFIG_DIGEST,
        true,
      ),
      false,
    );
    assert.equal(
      plannedPinMatches(
        pinnedEntries.map((e) => (e === entry ? { ...e, blob: '9'.repeat(40) } : e)),
        FROZEN_GLOBAL_CONFIG_DIGEST,
        true,
      ),
      false,
    );
  }
});
test('global config drift or new target-specific config breaks intended pin', () => {
  assert.equal(plannedPinMatches(pinnedEntries, artifact, true), false);
  assert.equal(plannedPinMatches(pinnedEntries, FROZEN_GLOBAL_CONFIG_DIGEST, false), false);
});
test('actual deployment pin compares every exact required metadata value and rejects omissions', () => {
  assert.equal(deploymentPinMatches(FROZEN_DEPLOYMENT), true);
  for (const k of Object.keys(FROZEN_DEPLOYMENT)) {
    assert.equal(deploymentPinMatches({ ...FROZEN_DEPLOYMENT, [k]: null }), false);
    const missing = { ...FROZEN_DEPLOYMENT };
    delete missing[k];
    assert.equal(deploymentPinMatches(missing), false);
  }
});
test('pin metadata GET only fixed slug/project, no body endpoint or fallback', async () => {
  let calls = 0;
  assert.equal(
    await fetchPinnedDeployment('synthetic', 'xqeacpakadqfxjxjcewc', async (url, init) => {
      calls++;
      assert.equal(
        url,
        'https://api.supabase.com/v1/projects/xqeacpakadqfxjxjcewc/functions/venue-contact-enrich',
      );
      assert.equal(init.method, 'GET');
      assert.equal(init.redirect, 'error');
      assert.equal(init.body, undefined);
      return { ok: true, json: async () => FROZEN_DEPLOYMENT };
    }),
    true,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    fetchPinnedDeployment('synthetic', 'wrong', async () => {
      throw Error('not reached');
    }),
  );
  await assert.rejects(
    fetchPinnedDeployment('', 'xqeacpakadqfxjxjcewc', async () => {
      throw Error('not reached');
    }),
  );
  await assert.rejects(
    fetchPinnedDeployment('synthetic', 'xqeacpakadqfxjxjcewc', async () => ({ ok: false })),
  );
  assert.equal(
    await fetchPinnedDeployment('synthetic', 'xqeacpakadqfxjxjcewc', async () => ({
      ok: true,
      json: async () => ({ ...FROZEN_DEPLOYMENT, version: FROZEN_DEPLOYMENT.version + 1 }),
    })),
    false,
  );
});
test('strict fixed metadata-only native adapter, mocked no network', async () => {
  let calls = 0;
  const m = await fetchLedger('synthetic', 'xqeacpakadqfxjxjcewc', async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.supabase.com/v1/projects/xqeacpakadqfxjxjcewc/database/query');
    assert.equal(init.redirect, 'error');
    const query = JSON.parse(init.body).query;
    assert.match(query, /^select count\(\*\)::int as count/);
    assert.match(query, /md5\(array_to_string\(statements, chr\(10\)\)\)/);
    assert.doesNotMatch(query, /chr\(10\)\s*\|\|/);
    assert.doesNotMatch(query, /select\s+statements/);
    return { ok: true, json: async () => [{ count: 2, migrations: remote }] };
  });
  assert.equal(calls, 1);
  assert.equal(m.size, 2);
});
test('native adapter rejects wrong project, missing token, partial or error; no fallback', async () => {
  let calls = 0;
  const fn = async () => {
    calls++;
    return { ok: false };
  };
  await assert.rejects(fetchLedger('', 'xqeacpakadqfxjxjcewc', fn));
  await assert.rejects(fetchLedger('synthetic', 'other', fn));
  assert.equal(calls, 0);
  await assert.rejects(fetchLedger('synthetic', 'xqeacpakadqfxjxjcewc', fn));
  assert.equal(calls, 1);
  await assert.rejects(
    fetchLedger('synthetic', 'xqeacpakadqfxjxjcewc', async () => ({
      ok: true,
      json: async () => [{ count: 2, migrations: [row(old)] }],
    })),
  );
});

import { createHash } from 'node:crypto';
const docs = REVIEWED_DOCUMENTARY;
const docFiles = docs.map(({ path, blob }) => ({ path, blob }));
const docRows = docs.map(({ version, path, digest }) =>
  row(version, path.slice('supabase/migrations/'.length + 15, -4), digest),
);
const docBase = {
  current: inv([a, ...docFiles]),
  previous: inv([a]),
  successful: inv([a]),
  remote: ledger([row(old), ...docRows], docs.length + 1),
  readPendingSql: () => {
    throw Error('documentary SQL must not be read as pending');
  },
};
test('actual mandatory 81-entry observed historical package passes exact original receipts, no pending execution', () => {
  assert.equal(docs.length, 81);
  assert.deepEqual(planMigrations(docBase), { ok: true, reason: 'aligned', pending: [] });
});
test('every missing native or local historical receipt fails closed including both absent', () => {
  for (let i = 0; i < docs.length; i++) {
    const f = docFiles.filter((_, j) => j !== i),
      r = docRows.filter((_, j) => j !== i);
    assert.equal(
      planMigrations({ ...docBase, current: inv([a, ...f]) }).reason,
      'documentary_receipt_missing_or_mismatch',
    );
    assert.equal(
      planMigrations({ ...docBase, remote: ledger([row(old), ...r], docs.length) }).reason,
      'documentary_receipt_missing_or_mismatch',
    );
    assert.equal(
      planMigrations({
        ...docBase,
        current: inv([a, ...f]),
        remote: ledger([row(old), ...r], docs.length),
      }).reason,
      'documentary_receipt_missing_or_mismatch',
    );
  }
});
test('every historical local blob and native digest mismatch fails closed even if already present on base', () => {
  for (let i = 0; i < docs.length; i++) {
    const f = docFiles.map((x, j) => (j === i ? { ...x, blob: '8'.repeat(40) } : x));
    const r = docRows.map((x, j) => (j === i ? { ...x, digest: '8'.repeat(32) } : x));
    assert.equal(
      planMigrations({ ...docBase, current: inv([a, ...f]), previous: inv([a, ...f]) }).reason,
      'documentary_receipt_missing_or_mismatch',
    );
    assert.equal(
      planMigrations({ ...docBase, remote: ledger([row(old), ...r], docs.length + 1) }).reason,
      'documentary_receipt_missing_or_mismatch',
    );
  }
});
test('additional unreviewed remote historical identity cannot slip into approved package', () => {
  const extra = file('20260102000000', 'unexpected', '7'.repeat(40)),
    extraRow = row('20260102000000', 'unexpected');
  const rr = ledger([row(old), ...docRows, extraRow], docs.length + 2);
  assert.equal(planMigrations({ ...docBase, remote: rr }).reason, 'remote_only_migration');
  assert.equal(
    planMigrations({ ...docBase, remote: rr, current: inv([a, ...docFiles, extra]) }).reason,
    'new_historical_receipt_unverified',
  );
});
test('two exact multi-statement CMS originals bind observed newline-joined receipt digests, no alternate separator', () => {
  assert.equal(
    docs.find((x) => x.version === '99991798680531').digest,
    'ef241e1d09769094ba656c61c32b8127',
  );
  assert.equal(
    docs.find((x) => x.version === '99991798706663').digest,
    '6c89c06252ebf13784fbffe80ca3ea84',
  );
  const hash = (s) => createHash('md5').update(s).digest('hex');
  const fake = ['select synthetic_one', 'select synthetic_two'];
  assert.notEqual(hash(fake.join('\n')), hash(fake.join(';\n\n')));
});

import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  chmodSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const workflow = readFileSync(
  join(repo, '.github/workflows/deploy-supabase-functions.yml'),
  'utf8',
);
function step(name) {
  const lines = workflow.split('\n');
  const i = lines.indexOf('      - name: ' + name);
  assert.ok(i >= 0, 'missing actual workflow step ' + name);
  let j = i + 1;
  while (j < lines.length && lines[j] !== '        run: |' && !lines[j].startsWith('      - name:'))
    j++;
  assert.equal(lines[j], '        run: |');
  const out = [];
  for (j++; j < lines.length && (lines[j].startsWith('          ') || lines[j] === ''); j++)
    out.push(lines[j].slice(10));
  return out.join('\n');
}
function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'qg-release-guard-'));
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Synthetic',
    GIT_AUTHOR_EMAIL: 'synthetic@example.invalid',
    GIT_COMMITTER_NAME: 'Synthetic',
    GIT_COMMITTER_EMAIL: 'synthetic@example.invalid',
    RUNNER_TEMP: dir,
    SUPABASE_ACCESS_TOKEN: 'synthetic-test-token',
    SUPABASE_PROJECT_REF: 'xqeacpakadqfxjxjcewc',
    DIFF_BASE_VERIFIED: 'true',
    REDEPLOY_ALL: 'false',
  };
  const write = (path, body) => {
    const i = path.lastIndexOf('/');
    if (i >= 0) mkdirSync(join(dir, path.slice(0, i)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  const cmd = (p, args, extra = {}) =>
    execFileSync(p, args, {
      cwd: dir,
      env: { ...env, ...extra },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const git = (...args) => cmd('git', args);
  try {
    env.PATH = join(dir, 'bin') + ':' + env.PATH;
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const realPython = execFileSync('which', ['python3'], { encoding: 'utf8' }).trim();
    // Synthetic exact source metadata ONLY for the pin observer; normal
    // migration inventory, git commits/diff and actual shell selection are real.
    write(
      'mock-pin-tree',
      pinnedEntries
        .map((e) => e.mode + ' ' + e.type + ' ' + e.blob + '\t' + e.path + '\0')
        .join(''),
    );
    write(
      'mock-osm-tree',
      Object.entries(OSM_FROZEN_SOURCE_BLOBS)
        .map(([path, blob]) => '100644 blob ' + blob + '\t' + path + '\0')
        .join(''),
    );
    write(
      'bin/git',
      '#!/bin/sh\nif [ "$1" = "ls-tree" ]; then\n for arg in "$@"; do\n  if [ "$arg" = "supabase/functions/venue-contact-enrich/index.ts" ]; then\n   if [ "$MOCK_PIN_SOURCE_FAIL" = "true" ]; then exit 0; fi\n   cat "$RUNNER_TEMP/mock-pin-tree"; exit 0\n  fi\n  if [ "$arg" = "supabase/functions/source-osm-venue/index.ts" ]; then\n   if [ "$MOCK_OSM_SOURCE_FAIL" = "true" ]; then exit 0; fi\n   cat "$RUNNER_TEMP/mock-osm-tree"; exit 0\n  fi\n done\nfi\nexec "' +
        realGit +
        '" "$@"\n',
    );
    chmodSync(join(dir, 'bin/git'), 0o755);
    write(
      'bin/python3',
      '#!/bin/sh\nif [ "$1" = "-c" ]; then\n cat >/dev/null\n printf "%s\\n" \'["' +
        FROZEN_GLOBAL_CONFIG_DIGEST +
        '",true]\'\n exit 0\nfi\nexec "' +
        realPython +
        '" "$@"\n',
    );
    chmodSync(join(dir, 'bin/python3'), 0o755);
    write(
      'bin/supabase',
      '#!/bin/sh\ncase "$1 $2" in\n "link --project-ref") printf "link\\n" >> "$RUNNER_TEMP/mock-actions";;\n "db push") printf "push\\n" >> "$RUNNER_TEMP/mock-actions"; if [ "$MOCK_PUSH_FAIL" = "true" ]; then exit 1; fi; touch "$RUNNER_TEMP/mock-applied";;\n "functions deploy") printf "deploy %s\\n" "$3" >> "$RUNNER_TEMP/mock-actions";;\n *) exit 90;;\nesac\n',
    );
    chmodSync(join(dir, 'bin/supabase'), 0o755);
    write(
      'mock-fetch.mjs',
      `import fs from 'node:fs';
globalThis.fetch=async(url,init)=>{
 if(init.headers.Authorization!=='Bearer synthetic-test-token') throw Error('unexpected auth');
 if(url==='https://api.supabase.com/v1/projects/xqeacpakadqfxjxjcewc/functions/venue-contact-enrich'&&init.method==='GET'){
  if(process.env.MOCK_PIN_UNAVAILABLE==='true')return {ok:false};
  const pin=${JSON.stringify(FROZEN_DEPLOYMENT)};
  if(process.env.MOCK_PIN_MISMATCH==='true')pin.version++;
  return {ok:true,json:async()=>pin};
 }
 if(url==='https://api.supabase.com/v1/projects/xqeacpakadqfxjxjcewc/functions/source-osm-venue'&&init.method==='GET'){
  if(process.env.MOCK_OSM_UNAVAILABLE==='true')return {ok:false};
  const pin=${JSON.stringify(OSM_FROZEN_DEPLOYMENT)};
  if(process.env.MOCK_OSM_MISMATCH==='true')pin.version++;
  return {ok:true,json:async()=>pin};
 }
 if(url!=='https://api.supabase.com/v1/projects/xqeacpakadqfxjxjcewc/database/query'||init.method!=='POST') throw Error('unexpected network');
 const rows=[{version:'20260101000000',name:'ordinary',digest:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'}];
 if(process.env.MOCK_DRIFT==='true') rows.push({version:'20260102000000',name:'missing',digest:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'});
 if(fs.existsSync(process.env.RUNNER_TEMP+'/mock-applied')) rows.push({version:'99991798706664',name:'new',digest:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'});
 return {ok:true,json:async()=>[{count:rows.length,migrations:rows}]};
};`,
    );
    env.NODE_OPTIONS = '--import=' + join(dir, 'mock-fetch.mjs');
    write('supabase/config.toml', '[functions.ordinary-edge]\nverify_jwt = true\n');
    write('supabase/functions/README.md', 'Function inventory');
    write('supabase/functions/ordinary-edge/index.ts', 'export const x = 1;\n');
    write('supabase/functions/venue-contact-enrich/index.ts', 'export const frozen = true;\n');
    for (const path of Object.keys(OSM_FROZEN_SOURCE_BLOBS).filter((p) =>
      p.startsWith('supabase/functions/source-osm-venue/'),
    ))
      write(path, 'export const osmFrozen = true;\n');
    write('supabase/migrations/20260101000000_ordinary.sql', 'select 1;\n');
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    // This miniature fabricated ledger intentionally contains no historical
    // package. Substitute ONLY the static table binding in its disposable
    // test copy. Production CLI has no override. Actual 15 receipts are tested
    // above against the unmodified imported planner and exact static table.
    const source = readFileSync(join(repo, 'scripts/deploy-supabase-release-guard.mjs'), 'utf8');
    const binding = 'documentary: REVIEWED_DOCUMENTARY,';
    assert.equal(source.split(binding).length, 2);
    write(
      'scripts/deploy-supabase-release-guard.mjs',
      source.replace(binding, 'documentary: Object.freeze([]),'),
    );
    copyFileSync(
      join(repo, 'scripts/supabase-function-config-changes.py'),
      join(dir, 'scripts/supabase-function-config-changes.py'),
    );
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'synthetic base');
    env.DIFF_BASE = git('rev-parse', 'HEAD');
    write('supabase/functions/ordinary-edge/index.ts', 'export const x = 2;\n');
    const commit = () => {
      git('add', 'supabase');
      git('commit', '-qm', 'synthetic release');
    };
    const state = join(dir, 'qg-supabase-release-state.json');
    const guard = (mode, extra = {}) =>
      cmd(process.execPath, ['scripts/deploy-supabase-release-guard.mjs', mode, state], extra);
    const run = (name, extra = {}) => cmd('bash', ['-eo', 'pipefail', '-c', step(name)], extra);
    const actions = () => {
      try {
        return readFileSync(join(dir, 'mock-actions'), 'utf8');
      } catch {
        return '';
      }
    };
    fn({ dir, write, commit, guard, run, actions, state, env });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
test('Tripadvisor helper selects its consumer and ignores root documentation', () =>
  fixture(({ write, commit, guard, run, actions, env, dir }) => {
    write('supabase/functions/venue-enrich-tripadvisor/index.ts', 'export const x = 1;');
    commit();
    env.DIFF_BASE = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
    write('supabase/functions/README.md', 'Updated documentation');
    write('supabase/functions/_shared/tripadvisor-match.ts', 'export const match = true;');
    commit();
    assert.equal(guard('preflight'), 'unchanged');
    run('Deploy changed edge functions');
    assert.equal(actions(), 'deploy venue-enrich-tripadvisor\n');
    assert.equal(guard('final'), '');
  }));

test('actual force selection retains exact verified frozen worker; clean final', () =>
  fixture(({ commit, guard, run, actions }) => {
    commit();
    assert.equal(guard('preflight'), 'unchanged');
    run('Deploy changed edge functions', { REDEPLOY_ALL: 'true' });
    assert.equal(actions(), 'deploy ordinary-edge\n');
    assert.equal(guard('final'), '');
  }));
test('actual drift with force selection retains all unproven candidates; red final', () =>
  fixture(({ commit, guard, run, actions }) => {
    commit();
    assert.equal(guard('preflight', { MOCK_DRIFT: 'true' }), 'blocked');
    run('Deploy changed edge functions', { REDEPLOY_ALL: 'true' });
    assert.equal(actions(), '');
    assert.throws(() => guard('final'));
  }));
test('actual ordinary prospective workflow push+postflight then independent normal deployment', () =>
  fixture(({ write, commit, guard, run, actions }) => {
    write('supabase/migrations/99991798706664_new.sql', 'select 2;\n');
    commit();
    assert.equal(guard('preflight'), 'push');
    run('Push migrations');
    run('Deploy changed edge functions');
    assert.equal(actions(), 'link\npush\ndeploy ordinary-edge\n');
    assert.equal(guard('final'), '');
  }));
test('actual failed push retains candidate after workflow recorded failure; red final', () =>
  fixture(({ write, commit, guard, run, actions }) => {
    write('supabase/migrations/99991798706664_new.sql', 'select 2;\n');
    commit();
    assert.equal(guard('preflight'), 'push');
    run('Push migrations', { MOCK_PUSH_FAIL: 'true' });
    run('Deploy changed edge functions');
    assert.equal(actions(), 'link\npush\n');
    assert.throws(() => guard('final'));
  }));
test('actual untracked migration makes preflight unavailable, cannot invoke deployment filter', () =>
  fixture(({ write, commit, guard, actions }) => {
    commit();
    write('supabase/migrations/99991798706664_new.sql', 'select 2;\n');
    assert.throws(() => guard('preflight'));
    assert.throws(() => guard('filter'));
    assert.equal(actions(), '');
  }));

test('actual pending ledger changes between preflight and push; recheck stops SQL', () =>
  fixture(({ write, commit, guard, run, actions }) => {
    write('supabase/migrations/99991798706664_new.sql', 'select 2;\n');
    commit();
    assert.equal(guard('preflight'), 'push');
    run('Push migrations', { MOCK_DRIFT: 'true' });
    run('Deploy changed edge functions');
    assert.equal(actions(), 'link\n');
    assert.throws(() => guard('final'));
  }));

test('aligned history, pinned worker retention not deployment', () => {
  assert.deepEqual(plan(), { ok: true, reason: 'aligned', pending: [] });
  assert.deepEqual(
    planEdges({
      targets: ['venue-contact-enrich'],
      schemaState: 'unchanged',
      artifact,
      pinVerified: true,
    }),
    { allowed: [], held: [], retained: ['venue-contact-enrich'], failRun: false },
  );
});
test('actual ordinary clean release with frozen not selected advances normal baseline, pin remains', () =>
  fixture(({ commit, guard, run, actions }) => {
    commit();
    assert.equal(guard('preflight'), 'unchanged');
    run('Deploy changed edge functions');
    assert.equal(actions(), 'deploy ordinary-edge\n');
    assert.equal(guard('final'), '');
  }));

for (const flag of ['MOCK_PIN_MISMATCH', 'MOCK_PIN_UNAVAILABLE', 'MOCK_PIN_SOURCE_FAIL'])
  test('actual release fails closed on ' + flag, () =>
    fixture(({ commit, guard, run, actions }) => {
      commit();
      assert.equal(guard('preflight', { [flag]: 'true' }), 'blocked');
      run('Deploy changed edge functions', { REDEPLOY_ALL: 'true', [flag]: 'true' });
      assert.equal(actions(), '');
      assert.throws(() => guard('final', { [flag]: 'true' }));
    }),
  );
test('actual pin changes after unrelated deployment, final red and no frozen deploy', () =>
  fixture(({ commit, guard, run, actions }) => {
    commit();
    assert.equal(guard('preflight'), 'unchanged');
    run('Deploy changed edge functions');
    assert.equal(actions(), 'deploy ordinary-edge\n');
    assert.throws(() => guard('final', { MOCK_PIN_MISMATCH: 'true' }));
  }));

test('new unknown runtime file for frozen worker cannot quietly pass planned source pin', () =>
  fixture(({ write, commit, guard, actions }) => {
    write(
      'supabase/functions/venue-contact-enrich/new-runtime.ts',
      'export const newRuntime=true;\n',
    );
    commit();
    assert.equal(guard('preflight'), 'blocked');
    assert.equal(actions(), '');
  }));

test('native ledger drift after unchanged preflight stops edge deployment', () =>
  fixture(({ commit, guard, run, actions }) => {
    commit();
    assert.equal(guard('preflight'), 'unchanged');
    run('Deploy changed edge functions', { MOCK_DRIFT: 'true' });
    assert.equal(actions(), '');
    assert.throws(() => guard('final'));
  }));
test('native ledger drift after ordinary edge deployment leaves final red', () =>
  fixture(({ commit, guard, run, actions }) => {
    commit();
    assert.equal(guard('preflight'), 'unchanged');
    run('Deploy changed edge functions');
    assert.equal(actions(), 'deploy ordinary-edge\n');
    assert.throws(() => guard('final', { MOCK_DRIFT: 'true' }));
  }));

const secondHeld = file(
  '99991798707761',
  'venue_email_payload_backfill',
  '6d2cd6c3d875502917acfd3cbf3f3ad419b1af05',
);
const firstRenamed = file(
  R,
  'org_contact_crawl_and_email_sync',
  'ec9c606be281f2903b2883272ab55e51007b227c',
);
test('prior applied or pending migration identities are never deleted after external execution', () => {
  reason(
    { previous: inv([...stable, secondHeld, firstRenamed]), successful: inv([a, held]) },
    'base_migration_identity_changed',
  );
});
test('second migration cannot be deleted with altered body or renamed path', () => {
  reason(
    {
      previous: inv([
        ...stable,
        file(secondHeld.path.match(/(\d{14})_/)[1], 'venue_email_payload_backfill', '4'.repeat(40)),
      ]),
      successful: inv([a, held]),
    },
    'base_migration_identity_changed',
  );
});
test('new second migration cannot be present or applied after deferral', () => {
  reason({ current: inv([...stable, secondHeld]) }, 'held_execution_identity_present');
  reason(
    { remote: ledger([...remote, row('99991798707761', 'venue_email_payload_backfill')], 3) },
    'held_version_already_applied',
  );
  reason(
    { current: inv([...stable, file(next, 'unrelated', secondHeld.blob)]) },
    'held_execution_identity_present',
  );
  reason(
    { current: inv([...stable, file(next, 'venue_email_payload_backfill', '3'.repeat(40))]) },
    'held_execution_identity_present',
  );
});
test('renamed or copied backfill SQL fails closed', () => {
  assert.equal(heldSql("update venues set email = 'synthetic' from venue_sources"), true);
  assert.equal(
    heldSql("select public.cron_reschedule_logged('venue_contact_enrich','* * * * *','synthetic')"),
    true,
  );
});

test('second OSM runtime pin verifies exact artifact, source closure and known config', async () => {
  const entries = Object.entries(OSM_FROZEN_SOURCE_BLOBS).map(([path, blob]) => ({
    path,
    blob,
    type: 'blob',
    mode: '100644',
  }));
  assert.equal(
    plannedPinMatches(entries, FROZEN_GLOBAL_CONFIG_DIGEST, true, 'source-osm-venue'),
    true,
  );
  assert.equal(
    plannedPinMatches(entries.slice(1), FROZEN_GLOBAL_CONFIG_DIGEST, true, 'source-osm-venue'),
    false,
  );
  assert.equal(
    plannedPinMatches(entries, FROZEN_GLOBAL_CONFIG_DIGEST, false, 'source-osm-venue'),
    false,
  );
  assert.equal(deploymentPinMatches(OSM_FROZEN_DEPLOYMENT, 'source-osm-venue'), true);
  assert.equal(deploymentPinMatches(FROZEN_DEPLOYMENT, 'source-osm-venue'), false);
  assert.equal(
    await fetchPinnedDeployment(
      'synthetic',
      'xqeacpakadqfxjxjcewc',
      async (url, init) => {
        assert.equal(
          url,
          'https://api.supabase.com/v1/projects/xqeacpakadqfxjxjcewc/functions/source-osm-venue',
        );
        assert.equal(init.method, 'GET');
        return { ok: true, json: async () => OSM_FROZEN_DEPLOYMENT };
      },
      'source-osm-venue',
    ),
    true,
  );
});
test('force selection retains both frozen workers and only unrelated worker deploys', () =>
  fixture(({ commit, guard, run, actions }) => {
    commit();
    assert.equal(guard('preflight'), 'unchanged');
    run('Deploy changed edge functions', { REDEPLOY_ALL: 'true' });
    assert.equal(actions(), 'deploy ordinary-edge\n');
    assert.equal(guard('final'), '');
  }));
for (const flag of ['MOCK_OSM_SOURCE_FAIL', 'MOCK_OSM_UNAVAILABLE', 'MOCK_OSM_MISMATCH'])
  test('second OSM pin fails closed ' + flag, () =>
    fixture(({ commit, guard, run, actions }) => {
      commit();
      assert.equal(guard('preflight', { [flag]: 'true' }), 'blocked');
      run('Deploy changed edge functions', { REDEPLOY_ALL: 'true', [flag]: 'true' });
      assert.equal(actions(), '');
      assert.throws(() => guard('final', { [flag]: 'true' }));
    }),
  );

test('all thirty-four applied originals retained but none may become a pending execution identity', () => {
  const applied = docs.filter((r) => r.version >= '99991798707761');
  assert.equal(applied.length, 34);
  for (const receipt of applied) {
    const without = docRows.filter((x) => x.version !== receipt.version);
    assert.equal(
      planMigrations({ ...docBase, remote: ledger([row(old), ...without], docs.length) }).ok,
      false,
    );
    assert.equal(
      planMigrations({
        ...docBase,
        current: inv([a, ...docFiles.filter((f) => f.path !== receipt.path)]),
      }).ok,
      false,
    );
  }
});
test('reviewed location migrations cannot be replayed under another version', () => {
  const locations = docs.filter((r) => r.version.startsWith('20270101') || r.version.startsWith('20270102'));
  assert.equal(locations.length, 31);
  const alternateSources = [
    { blob: 'db8cabd385dd7c68ddb86a7183e8159e1be181d6' }, // Archive without trailing newline
    { blob: '55617a2a04ede6040841bfcba75238931bff6757' }, // Japanese addresses with transaction wrapper
  ];
  for (const { blob } of [...locations, ...alternateSources]) {
    const copy = file('99991798810001', 'unexpected_replay', blob);
    assert.equal(
      planMigrations({
        ...docBase,
        current: inv([a, ...docFiles, copy]),
        readPendingSql: () => 'select 1;',
      }).reason,
      'held_execution_identity_present',
    );
  }
});

test('known applied protected blob copied under new identity is blocked', () => {
  const candidate = file(
    '99991798716831',
    'other_name',
    '332e8b4ec526f30676fe0f1b843e3392aa643420',
  );
  assert.equal(
    planMigrations({
      ...docBase,
      current: inv([a, ...docFiles, candidate]),
      readPendingSql: () => 'select 1;',
    }).reason,
    'held_execution_identity_present',
  );
});

test('only pinned, previously unapplied sources may be replaced by exact live receipts', () => {
  const moved = docs.filter((r) => r.replaces);
  assert.equal(moved.length, 13);
  for (const r of moved) {
    const original = { path: r.path.replace(r.version, r.replaces), blob: r.originalBlob ?? r.blob };
    const previous = inv([a, original]);
    assert.equal(planMigrations({ ...docBase, previous, successful: previous }).reason, 'aligned');
    for (const changed of [
      { ...original, blob: '1'.repeat(40) },
      { ...original, path: original.path.replace('.sql', '_changed.sql') },
    ]) {
      assert.equal(planMigrations({ ...docBase, previous: inv([a, changed]) }).ok, false);
    }
    const remote = ledger([row(old), ...docRows, row(r.replaces)], docs.length + 2);
    assert.equal(planMigrations({ ...docBase, previous, remote }).ok, false);
  }
});

test('the old public memorial policy cannot be replayed under another version', () => {
  const oldPolicy = file('99991798899999', 'public_links', 'be08ad32e8e045d4ef2681d0e3aaae0f37970898');
  assert.equal(
    planMigrations({ ...docBase, current: inv([a, ...docFiles, oldPolicy]) }).reason,
    'held_execution_identity_present',
  );
});

test('renumbered SQL blobs cannot execute even under another version', () => {
  for (const { path } of docs.filter((r) => r.replaces)) {
    const sql = readFileSync(path);
    const blob = createHash('sha1')
      .update('blob ' + sql.length + '\0')
      .update(sql)
      .digest('hex');
    const copy = file('99991798899999', 'renamed_hold', blob);
    assert.equal(
      planMigrations({ ...docBase, current: inv([a, ...docFiles, copy]) }).reason,
      'held_execution_identity_present',
    );
  }
});

// Replay the earlier release against its ledger before the newer address receipts.
const historicalDocs = docs.filter((r) => r.version < '99991798820205');
const historicalFiles = historicalDocs.map(({ path, blob }) => ({ path, blob }));
const historicalBase = {
  ...docBase,
  reviewed: { ...REVIEWED, documentary: historicalDocs },
  remote: ledger(
    [row(old), ...docRows.filter((r) => r.version < '99991798820205')],
    historicalDocs.length + 1,
  ),
};

test('only the original unscheduled event email migration may advance from main', () => {
  const version = '99991798798060';
  const path = 'supabase/migrations/99991798798060_event_emails_triggers.sql';
  const sql = readFileSync(path, 'utf8');
  const blob = createHash('sha1')
    .update('blob ' + Buffer.byteLength(sql) + '\0' + sql)
    .digest('hex');
  const decide = (id, text) => {
    const current = inv([...historicalFiles, a, { path, blob: id }]);
    return planMigrations({
      ...historicalBase,
      current,
      previous: current,
      readPendingSql: () => text,
    });
  };
  assert.deepEqual(decide(blob, sql).pending, [version]);
  assert.equal(decide('8'.repeat(40), sql).ok, false);
  assert.equal(decide(blob, sql + '\nselect cron.schedule(').ok, false);
});

test('release only the four intact main migrations, in version order', () => {
  const paths = [
    '99991798798060_event_emails_triggers',
    '99991798799706_venue_memorials_to_landmarks',
    '99991798803813_landmark_memorial_descriptions',
    '99991798804925_landmarks_wikipedia_lgbtq_memorials',
  ].map((name) => 'supabase/migrations/' + name + '.sql');
  const files = paths.map((path) => {
    const sql = readFileSync(path);
    const blob = createHash('sha1')
      .update('blob ' + sql.length + '\0')
      .update(sql)
      .digest('hex');
    return { path, blob };
  });
  const check = (changed) => {
    const current = inv([...historicalFiles, a, ...changed]);
    return planMigrations({
      ...historicalBase,
      current,
      previous: current,
      readPendingSql: (f) => readFileSync(f.path, 'utf8'),
    });
  };
  assert.deepEqual(
    check(files).pending,
    paths.map((p) => p.split('/').at(-1).slice(0, 14)),
  );
  for (const file of files) {
    assert.equal(
      check(files.map((f) => (f === file ? { ...f, blob: 'e'.repeat(40) } : f))).ok,
      false,
    );
  }
});

test('exact native documentary sources cannot be replayed as fresh migration blobs', () => {
  const ids = ['20270101205716', '20270101211846', '99991798820515', '99991798820516', '99991798876498'];
  for (const version of ids) {
    const r = REVIEWED_DOCUMENTARY.find(x => x.version === version);
    assert.ok(r);
    const sql = readFileSync(r.path);
    const blob = createHash('sha1').update('blob ' + sql.length + '\0').update(sql).digest('hex');
    assert.equal(blob, r.blob);
    assert.equal(createHash('md5').update(sql).digest('hex'),r.digest);
    assert.equal(planMigrations({...docBase,current:inv([a,...docFiles,file('99991798899999','unexpected_replay',blob)])}).reason,'held_execution_identity_present');
  }
});

test('native venue audience history remains documentary only; exact protection is sole new pending', () => {
  const receipt = REVIEWED_DOCUMENTARY.find(r => r.version === '20270101211846');
  assert.ok(receipt);
  const original = file(receipt.version, 'venue_target_group_review', receipt.blob);
  const pendingPath = 'supabase/migrations/99991798841400_accept_exact_venue_audience.sql';
  const pendingSql = readFileSync(pendingPath);
  const pendingBlob = createHash('sha1').update('blob ' + pendingSql.length + '\0').update(pendingSql).digest('hex');
  const prospective = file('99991798841400', 'accept_exact_venue_audience', pendingBlob);
  assert.match(pendingSql.toString('utf8'), /create or replace function public\.accept_exact_venue_audience_20270101\(/);
  assert.doesNotMatch(pendingSql.toString('utf8'), /select\s+public\.accept_exact_venue_audience_20270101\(/i);
  const latestApplied = file('99991798841399', 'schlagernackt_2027_date_and_addresses', '55f5c687ccf52778aac2a765e441ad204361325f');
  const latestReceipt = row('99991798841399', 'schlagernackt_2027_date_and_addresses', '872852b09d8c3ab0488db09d8442202c');
  const rr = [...remote, row(receipt.version, 'venue_target_group_review', receipt.digest), latestReceipt];
  const approved = { documentary: [receipt], priorPending: [], compatibleEdges: [] };
  const settings = {
    current: inv([...stable, original, latestApplied, prospective]),
    previous: inv([...stable, latestApplied]),
    successful: inv([...stable, latestApplied]),
    remote: ledger(rr, rr.length),
    readPendingSql: (f) => {
      assert.equal(f.version, '99991798841400');
      return pendingSql.toString('utf8');
    },
    reviewed: approved,
  };
  assert.deepEqual(plan(settings), { ok: true, reason: 'ordinary_or_exact_reviewed_pending', pending: ['99991798841400'] });
  reason({ ...settings, remote: ledger([...remote, row(receipt.version, 'venue_target_group_review', '0'.repeat(32)), latestReceipt], rr.length) }, 'documentary_receipt_missing_or_mismatch');
  reason({ ...settings, current: inv([...stable, file(receipt.version, 'venue_target_group_review', '0'.repeat(40)), latestApplied, prospective]) }, 'documentary_receipt_missing_or_mismatch');
  reason({ ...settings, remote: ledger([...remote, latestReceipt], remote.length+1) }, 'documentary_receipt_missing_or_mismatch');
  reason({ ...settings, current: inv([...stable, original, latestApplied, file('99991798839993', 'accept_exact_venue_audience', pendingBlob)]) }, 'out_of_order_pending');
  reason({ ...settings, remote: ledger([...rr, row('20270101205716', 'unreviewed_unrelated')], rr.length+1) }, 'remote_only_migration');
});

