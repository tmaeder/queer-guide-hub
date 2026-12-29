#!/usr/bin/env node
import { readdirSync } from 'node:fs'
import { fetchRemoteMigrations } from './lib/remote-migrations.mjs'
import { findStrandedMigrations } from './lib/remote-migration-order.mjs'

let remote
try {
  remote = await fetchRemoteMigrations()
} catch {
  console.error('Could not read applied migration history. Remote ordering is unverified.')
  process.exit(2)
}
const result = findStrandedMigrations(readdirSync('supabase/migrations'), remote)
if (result.status === 'unverified') {
  console.error('No verified remote migration history. Remote ordering is unverified.')
  process.exit(2)
}
if (result.stranded.length) {
  console.error(`\n${result.stranded.length} unapplied migration(s) precede the actual remote max ${result.maxApplied}:`)
  for (const { file } of result.stranded) console.error(`  - ${file}`)
  console.error('Plain db push cannot apply any pending migrations. Audit each file against the current schema and dependencies before renumbering. Do not use --include-all or mark unapplied SQL as applied.')
  process.exit(1)
}
console.log(`Remote migration order verified (applied maximum: ${result.maxApplied ?? 'empty history'}); no stranded migrations.`)
