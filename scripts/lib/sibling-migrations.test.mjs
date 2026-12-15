import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSiblingMigrationDirectory, findSiblingCollisions } from './sibling-migrations.mjs'

test('bounded sibling reads preserve literal paths, symlink identity and real collisions', t => {
  const root = mkdtempSync(join(tmpdir(), 'qg-siblings-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const worktree = join(root, "worktree 'quoted' $HOME")
  mkdirSync(join(worktree, 'supabase/migrations'), { recursive: true })
  writeFileSync(join(worktree, 'supabase/migrations/20261215000000_other.sql'), 'select 1;')
  symlinkSync(worktree, join(root, 'alias'))
  const result = readSiblingMigrationDirectory(join(root, 'alias'))
  assert.equal(result.real, realpathSync(worktree))
  assert.deepEqual(result.files, ['20261215000000_other.sql'])
  const collisions = findSiblingCollisions(['20261215000000_ours.sql'], () => true,
    result.files.map(file => ({ worktree, file })))
  assert.equal(collisions.length, 1)
  assert.equal(collisions[0].oursIsNew, true)
  assert.equal(readSiblingMigrationDirectory(join(root, 'missing')), null)
})

test('an actual stalled directory read is killed within deadline and later siblings still scan', { timeout: 5000 }, t => {
  const root = mkdtempSync(join(tmpdir(), 'qg-stalled-siblings-'))
  const previousOptions = process.env.NODE_OPTIONS
  t.after(() => {
    if (previousOptions === undefined) delete process.env.NODE_OPTIONS
    else process.env.NODE_OPTIONS = previousOptions
    rmSync(root, { recursive: true, force: true })
  })
  for (const name of ['blocked', 'healthy']) mkdirSync(join(root, name, 'supabase/migrations'), { recursive: true })
  const preload = join(root, 'preload.cjs')
  writeFileSync(preload, `const fs=require('node:fs'); const original=fs.readdirSync;
    fs.readdirSync=(path,...args)=>String(path).includes('/blocked/')
      ? Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0)
      : original(path,...args);`)
  process.env.NODE_OPTIONS = `--require ${JSON.stringify(preload)}`
  const warnings = t.mock.method(console, 'warn', () => {})
  const started = performance.now()
  assert.equal(readSiblingMigrationDirectory(join(root, 'blocked'), { timeoutMs: 200 }), null)
  assert.ok(performance.now() - started < 3000)
  assert.equal(warnings.mock.callCount(), 1)
  assert.deepEqual(readSiblingMigrationDirectory(join(root, 'healthy')).files, [])
})
