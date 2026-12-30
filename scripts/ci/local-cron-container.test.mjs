import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assertLocalRunner,
  assertInboxPolicySource,
  assertFresh,
  validateContainer,
  dockerArguments,
  psqlArguments,
} from './local-cron-container.mjs';

const project = 'xqeacpakadqfxjxjcewc';
const name = 'supabase_db_' + project;
const id = 'a'.repeat(64);
const now = Date.parse('2026-12-30T14:00:00Z');
const start = String(now - 1000);
const port = '54322';
const env = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' };
const config = `project_id = "${project}"\n`;
const meta = {
  id,
  name: '/' + name,
  project,
  compose: project,
  image: 'public.ecr.aws/supabase/postgres:17.6.1.123',
  running: true,
  health: 'healthy',
  created: new Date(now - 500).toISOString(),
  ports: {
    '5432/tcp': [
      { HostPort: port, HostIp: '0.0.0.0' },
      { HostPort: port, HostIp: '::' },
    ],
  },
  mounts: [{ Type: 'volume', Name: name, Destination: '/var/lib/postgresql/data' }],
};

test('only hosted runner with default local Docker Unix endpoint and exact project', () => {
  assert.doesNotThrow(() => assertLocalRunner(env, true, config));
  for (const bad of [
    {},
    { ...env, RUNNER_ENVIRONMENT: 'self-hosted' },
    { ...env, DOCKER_HOST: 'tcp://remote.example:2375' },
    { ...env, DOCKER_CONTEXT: 'remote' },
    { ...env, DOCKER_CONFIG: '/tmp/remote' },
    { ...env, DOCKER_TLS_VERIFY: '1' },
    { ...env, DOCKER_CERT_PATH: '/tmp/remote' },
  ])
    assert.throws(() => assertLocalRunner(bad, true, config));
  assert.throws(() => assertLocalRunner(env, false, config));
  assert.throws(() => assertLocalRunner(env, true, config + config));
  assert.throws(() => assertLocalRunner(env, true, 'project_id = "other"'));
});

test('requires no preexisting project container or data volume', () => {
  assert.equal(assertFresh('', '', '', now), String(now));
  assert.throws(() => assertFresh(id, '', '', now));
  assert.throws(() => assertFresh('', id, '', now));
  assert.throws(() => assertFresh('', '', name, now));
  assert.throws(() => assertFresh('', '', '', 0));
});

test('requires exact fresh local container metadata, port and volume', () => {
  assert.equal(validateContainer(meta, id, port, start, now), id);
  for (const changed of [
    { id: 'b'.repeat(64) },
    { name: '/foreign' },
    { project: 'foreign' },
    { compose: 'foreign' },
    { image: 'evil.example/supabase/postgres:17.6.1.123' },
    { running: false },
    { health: 'unhealthy' },
    { created: new Date(now - 2000).toISOString() },
    { created: new Date(now + 1).toISOString() },
    { ports: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '65432' }] } },
    { ports: { '5432/tcp': [{ HostIp: '192.0.2.1', HostPort: port }] } },
    { mounts: [{ ...meta.mounts[0], Type: 'bind' }] },
    { mounts: [{ ...meta.mounts[0], Name: 'production' }] },
    { mounts: [...meta.mounts, { Type: 'bind', Destination: '/host' }] },
  ]) {
    assert.throws(() => validateContainer({ ...meta, ...changed }, id, port, start, now));
  }
  assert.throws(() => validateContainer(meta, id + '\n' + id, port, start, now));
  assert.throws(() => validateContainer(meta, id, '54322?host=remote', start, now));
  assert.throws(() => validateContainer(meta, id, port, String(now - 7 * 60 * 60 * 1000), now));
});

test('privileged operation only uses the validated container id, its own loopback and fixed local role', () => {
  const args = dockerArguments(psqlArguments(id));
  assert.deepEqual(args, [
    '--host',
    'unix:///var/run/docker.sock',
    'exec',
    '-i',
    '--user',
    'postgres',
    id,
    'env',
    '-i',
    'PATH=/usr/local/bin:/usr/bin:/bin',
    'psql',
    '-X',
    '-w',
    '-qAt',
    '-h',
    '127.0.0.1',
    '-p',
    '5432',
    '-U',
    'supabase_admin',
    '-d',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
    '-f',
    '-',
  ]);
  assert.throws(() => psqlArguments('foreign'));
  assert.throws(() => psqlArguments('--privileged'));
});

test('local inbox policy restoration is pinned to the exact original migration bytes', () => {
  const original = readFileSync(
    'supabase/migrations/99991795368571_inbox_counts_dm_dedupe_realtime.sql',
  );
  assert.doesNotThrow(() => assertInboxPolicySource(original));
  assert.throws(
    () => assertInboxPolicySource(Buffer.concat([original, Buffer.from('\n-- changed')])),
    /migration bytes changed/,
  );
});
