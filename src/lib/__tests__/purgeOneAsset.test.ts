import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

const script = resolve(process.cwd(), 'scripts/purge-one-asset.sh');
const path = '/assets/js/command-6sVhd1UK.js';

const curlMock = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const url = args.find(a => a.startsWith('https://'));
const out = args.indexOf('-o') >= 0 ? args[args.indexOf('-o')+1] : null;
const mode = process.env.MOCK_MODE;
if (url.includes('/build-id.txt?')) {
  process.stdout.write('a'.repeat(40));
} else if (url.includes('/asset-list.txt?')) {
  fs.writeFileSync(out, mode === 'missing' ? '/assets/js/other-abcdef.js' : process.env.CURRENT_PATH);
  process.stdout.write('200|text/plain; charset=utf-8');
} else if (url.includes('/purge_cache')) {
  fs.writeFileSync(process.env.PAYLOAD_PATH, args[args.indexOf('--data')+1]);
  fs.writeFileSync(out, '{"success":true}');
} else {
  process.stdout.write(mode === 'bad-origin' && args.some(a => a.startsWith('Origin:')) ? '200|text/html' : '200|application/javascript');
}
`;

function run(asset: string, mode: string, scenario: string) {
  const dir = mkdtempSync(join(tmpdir(), 'qg-one-purge-'));
  try {
    writeFileSync(join(dir, 'curl'), curlMock, { mode: 0o755 });
    const payloadPath = join(dir, 'payload.json');
    const result = spawnSync('bash', [script, asset, mode], {
      env: { ...process.env, PATH: dir + ':' + process.env.PATH,
        MOCK_MODE: scenario, CURRENT_PATH: path, PAYLOAD_PATH: payloadPath,
        CLOUDFLARE_ZONE_ID: 'a'.repeat(32), CLOUDFLARE_PURGE_TOKEN: 'test-token' },
      encoding: 'utf8',
    });
    const payload = existsSync(payloadPath) ? JSON.parse(readFileSync(payloadPath, 'utf8')) : null;
    return { status: result.status, payload, text: result.stdout + result.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('rejects cross-domain, non-JavaScript, stale and bad-origin paths without purge', () => {
  for (const asset of ['https://example.test/assets/js/asset-abcdef.js','/assets/js/../asset-abcdef.js','/assets/js/asset-abcdef.css','/assets/js/asset-abcdef.js?foo=bar']) {
    const r = run(asset, '--execute', 'valid');
    expect(r.status).not.toBe(0);
    expect(r.payload).toBeNull();
  }
  for (const scenario of ['missing','bad-origin']) {
    const r = run(path, '--execute', scenario);
    expect(r.status).not.toBe(0);
    expect(r.payload).toBeNull();
  }
});
it('plan only is side-effect free and explicit execution permits precisely two variant keys', () => {
  const plan = run(path, '--plan', 'valid');
  expect(plan.status).toBe(0);
  expect(plan.payload).toBeNull();
  const execute = run(path, '--execute', 'valid');
  expect(execute.status).toBe(0);
  expect(execute.payload).toEqual({ files: [
    'https://queer.guide' + path,
    { url: 'https://queer.guide' + path, headers: { Origin: 'https://queer.guide' } },
  ]});
});
