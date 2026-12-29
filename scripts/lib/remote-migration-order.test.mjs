import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findStrandedMigrations } from './remote-migration-order.mjs'

test('only unapplied versions before actual max are stranded, including existing main files', () => {
  const files = ['99991798497900_lila_programme_occurrence_insert_hold.sql','99991798499000_city_translation_profile_parity.sql','99991798509691_profiles_location_not_selectable.sql','99991798512625_marketplace_enrichment_worklist.sql','99991798518575_city_translation_profile_parity.sql']
  const history = new Map([['99991798509691','profiles_location_not_selectable']])
  const result = findStrandedMigrations(files, history)
  assert.equal(result.status,'verified')
  assert.deepEqual(result.stranded.map(x => x.file), files.slice(0,2))
  assert.equal(result.maxApplied,'99991798509691')
})

test('ordinary out-of-order merges above remote max do not trip the post-merge check', () => {
  const history = new Map([['20261025100000','already_applied']])
  assert.deepEqual(findStrandedMigrations(['20261027100000_a.sql','20261026100000_b.sql'], history).stranded, [])
})

test('already applied historical recovery and matching remote max are allowed', () => {
  const history = new Map([['20261020100000','20261021100000_recovered'],['20261027100000','last']])
  assert.deepEqual(findStrandedMigrations(['20261020100000_recovered.sql','20261027100000_last.sql'],history).stranded,[])
})

test('remote-only higher version still determines the real applied maximum', () => {
  const history = new Map([['20261027100000','remote_only']])
  assert.equal(findStrandedMigrations(['20261026100000_pending.sql'],history).stranded.length,1)
})

test('missing or unreadable snapshot does not report verified success', () => {
  assert.deepEqual(findStrandedMigrations(['20261026100000_pending.sql'],null),{status:'unverified',maxApplied:null,stranded:[]})
})

test('genuinely empty remote history and synthetic all-zero baseline have no older unapplied version', () => {
  for (const history of [new Map(),new Map([['00000000000000','baseline']])]) {
    assert.deepEqual(findStrandedMigrations(['20261026100000_pending.sql'],history),{status:'verified',maxApplied:null,stranded:[]})
  }
})

test('malformed filenames do not introduce false ordering results; duplicates remain for the existing guard', () => {
  const history = new Map([['20261027100000','last']])
  const result = findStrandedMigrations(['readme.md','20261027_bad.sql','20261026100000_b.sql','20261026100000_a.sql'],history)
  assert.deepEqual(result.stranded.map(x=>x.file),['20261026100000_a.sql','20261026100000_b.sql'])
})

test('local baseline is ignored even when remote history contains real versions', () => {
  const history = new Map([['20261027100000', 'last']])
  const files = ['00000000000000_baseline.sql', '20261026100000_pending.sql']
  assert.deepEqual(findStrandedMigrations(files, history).stranded, [
    { version: '20261026100000', file: files[1] },
  ])
})
