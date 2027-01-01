#!/usr/bin/env node
/**
 * Security gate: anon and authenticated must not be able to read `email` on
 * public.venues / public.organizations / public.hotels (or venues.email_lower), nor
 * who checked a venue and how (venues.verified_by, verification_source,
 * verification_evidence).
 *
 * Emails are collected for the backend only (migration 99991798713605). RLS filters
 * rows, not columns, so the column ACL is the only protection. It regresses silently
 * through a blanket `GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon` (a table grant
 * subsumes the column ACL), through a new view without security_invoker, or — the other
 * direction — through a new column nobody granted, which breaks every select naming it.
 * The event trigger entity_email_grant_guard repairs the first and third after each
 * DDL statement; public.entity_email_exposure() reports anything still wrong.
 *
 * Fix when this fails: never grant the email column back. Route the read through a
 * SECURITY DEFINER RPC (admin_entity_email is the staff path).
 */

const BASE = process.env.SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!BASE || !KEY) {
  console.warn('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY not set — skipping entity email grant gate')
  process.exit(0)
}

const res = await fetch(`${BASE}/rest/v1/rpc/entity_email_exposure`, {
  method: 'POST',
  headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: '{}',
})

if (!res.ok) {
  const body = await res.text()
  // The gate reads prod; the migration reaches prod only on merge.
  if (res.status === 404 && body.includes('PGRST202')) {
    console.warn('⚠ entity_email_exposure() is not on prod yet — skipping until its migration lands.')
    process.exit(0)
  }
  console.error(`entity_email_exposure → HTTP ${res.status}: ${body}`)
  process.exit(1)
}

const rows = await res.json()
if (rows.length === 0) {
  console.log('✓ entity emails are unreadable to anon/authenticated and every public column is granted.')
  process.exit(0)
}

console.error('✗ entity email column ACL is wrong:\n')
for (const r of rows) console.error(`  [${r.kind}] ${r.object_name}  ${r.grantee ?? ''}: ${r.detail}`)
process.exit(1)
