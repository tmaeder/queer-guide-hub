import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'

// Batch mode replaces run_welcome_email_dispatch's per-user loop. Both modes
// must go through sendWelcome, so the idempotency (welcome_email_sent_at, then
// the welcome:<user_id> key) cannot differ between them.
const src = (await Deno.readTextFile(new URL('./index.ts', import.meta.url)))
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

Deno.test('both modes send through sendWelcome', () => {
  assertEquals((src.match(/await sendWelcome\(/g) ?? []).length, 2)
  assert(/if \(body\.user_id\) \{\s*const one = await sendWelcome\(supabase, body\.user_id, body\)/.test(src))
  assert(/const r = await sendWelcome\(supabase, row\.user_id\)/.test(src))
})

Deno.test('sendWelcome keeps the idempotency guards', () => {
  const fn = src.slice(src.indexOf('async function sendWelcome('), src.indexOf('const handler ='))
  assert(fn.includes('if (profile.welcome_email_sent_at)'), 'must skip users already welcomed')
  assert(fn.includes('idempotencyKey: `welcome:${profile.user_id}`'), 'must keep the send idempotency key')
  assert(
    fn.indexOf('await sendEmail(') < fn.indexOf('welcome_email_sent_at: new Date().toISOString()'),
    'must mark the user only after the send',
  )
})

Deno.test('batch mode reads the due list and caps it', () => {
  assert(/supabase\.rpc\("welcome_email_due", \{\s*p_limit: limit,?\s*\}\)/.test(src))
  assert(/Math\.min\(50,/.test(src), 'batch size must be capped')
  // A batch only fails when every user in it failed.
  assert(/examined > 0 && counts\.failed === examined \? 500 : 200/.test(src))
})
