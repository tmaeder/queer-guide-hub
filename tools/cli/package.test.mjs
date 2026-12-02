import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('npm tarball includes runnable official CLI identical to standalone source', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'queer-guide-cli-'));
  try {
    const packed = JSON.parse(
      execFileSync('npm', ['pack', './tools/cli', '--json', '--pack-destination', temporary], {
        encoding: 'utf8',
      }),
    )[0];
    assert.deepEqual(packed.files.map((file) => file.path).sort(), [
      'README.md',
      'cli.mjs',
      'package.json',
    ]);
    execFileSync('tar', ['-xzf', join(temporary, packed.filename), '-C', temporary]);
    const executable = join(temporary, 'package', 'cli.mjs');
    assert.equal(readFileSync(executable, 'utf8'), readFileSync('public/cli.mjs', 'utf8'));
    const metadata = JSON.parse(readFileSync(join(temporary, 'package', 'package.json'), 'utf8'));
    assert.equal(
      execFileSync(process.execPath, [executable, '--version'], { encoding: 'utf8' }).trim(),
      metadata.version,
    );
    assert.match(
      execFileSync(process.execPath, [executable, '--help'], { encoding: 'utf8' }),
      /Queer Guide CLI/,
    );
    const command = join(temporary, 'queer-guide');
    symlinkSync(executable, command);
    assert.equal(
      execFileSync(process.execPath, [command, '--version'], { encoding: 'utf8' }).trim(),
      metadata.version,
    );
    assert.equal(metadata.bin['queer-guide'], 'cli.mjs');
    assert.ok(packed.files.find((file) => file.path === 'cli.mjs').mode & 0o111);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
