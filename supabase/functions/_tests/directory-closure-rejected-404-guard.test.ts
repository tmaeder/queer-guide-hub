import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'

const url = new URL('../../migrations/99991798839991_directory_closure_rejected_404_guard.sql', import.meta.url)

Deno.test('closure watch preserves a human dismissal only for the exact older 404', async () => {
  const sql = await Deno.readTextFile(url)
  const old = sql.match(/\$old\$([\s\S]*?)\$old\$/)?.[1]
  const replacement = sql.match(/\$new\$([\s\S]*?)\$new\$/)?.[1]
  assertEquals(old, "and r.status='pending' and r.review_type='directory_closure_check'")
  assert(replacement)
  for (const guard of [
    "r.review_type='directory_closure_check'",
    "r.status='pending' or",
    "r.status='rejected' and r.resolved_by is not null",
    "s.evidence->>'website'='Publisher HTTP 404'",
    "r.resolved_at>=s.checked_at",
    "r.resolved_at>now()-interval '90 days'",
    "r.resolved_at<=now()",
  ]) assertStringIncludes(replacement, guard)

  // The patch changes only the inside of the existing same-entity / same-URL
  // newer-blocked-result EXISTS clause. It must not broaden the outer signal
  // set or reconcile existing rows during migration.
  assertStringIncludes(sql, "pg_get_functiondef('api_private.directory_closure_watch()'::regprocedure)")
  assertStringIncludes(sql, "length(src)-length(replace(src,anchor,''))<>length(anchor)")
  assertStringIncludes(sql, 'execute replace(src,anchor,replacement)')
  assert(!/\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM|TRUNCATE)\s+(?:public|api_private)\./i.test(sql))
  assert(!/\b(?:select|perform)\s+api_private\.directory_closure_watch\s*\(/i.test(sql))
})

Deno.test('closure-watch patch rejects anchor drift rather than guessing', async () => {
  const sql = await Deno.readTextFile(url)
  assertStringIncludes(sql, 'Unexpected directory_closure_watch predicate; refusing to patch')
  assertStringIncludes(sql, 'Unexpected duplicate old closure-watch predicate')
  assertStringIncludes(sql, 'if position(replacement in src)>0 then')
})
