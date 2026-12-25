import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guards 99991798212631: an AUTO-paused umbrella automation (a slug other
// functions gate on) must fail the nightly health run, not warn.
const root = resolve(__dirname, '../../..')
const stripComments = (s: string) => s.replace(/^\s*--.*$/gm, '').replace(/^\s*\/\/.*$/gm, '')
const sql = stripComments(
  readFileSync(resolve(root, 'supabase/migrations/99991798212631_automation_umbrella_signals.sql'), 'utf8'),
)
const script = readFileSync(resolve(root, 'scripts/check-pipeline-health.mjs'), 'utf8')
const section = (() => {
  const start = script.indexOf('rpc/automation_umbrella_signals')
  return script.slice(start, script.indexOf('\n}\n', start))
})()

describe('automation_umbrella_signals', () => {
  it('reports auto_paused only, never a deliberate pause', () => {
    expect(sql).toMatch(/where u\.lifecycle_state = 'auto_paused'/)
    expect(sql).not.toMatch(/lifecycle_state\s+in\s*\(/)
  })

  it('an umbrella is a slug gated by at least two functions', () => {
    expect(sql).toMatch(/having count\(g\.oid\) >= 2/)
    expect(sql).toMatch(/not\\s\+\(\\w\+\\\.\)\?enabled/)
  })

  it('is service_role only', () => {
    expect(sql).toMatch(/revoke all on function public\.automation_umbrella_signals\(\) from public, anon, authenticated/)
    expect(sql).toMatch(/grant execute on function public\.automation_umbrella_signals\(\) to service_role;/)
  })

  it('the positive control raises', () => {
    expect(sql).toMatch(/umbrellas_total'\)::int < 1 then\s+raise exception/)
  })
})

describe('check-pipeline-health 6d', () => {
  it('is wired before the terminal exit', () => {
    const at = script.indexOf('rpc/automation_umbrella_signals')
    expect(at).toBeGreaterThan(0)
    expect(at).toBeLessThan(script.lastIndexOf('process.exit(1)'))
  })

  it('hard-fails on a paused umbrella, a broken probe and an empty probe', () => {
    expect(section).toMatch(/else if \(paused\.length\) \{[\s\S]*?FAILED = true/)
    expect(section).toMatch(/else if \(!res\.ok\) \{[\s\S]*?FAILED = true/)
    expect(section).toMatch(/umbrellas_total \?\? 0\) < 1\) \{[\s\S]*?FAILED = true/)
    expect(section.match(/FAILED = true/g)?.length).toBe(4)
  })

  it('only a 404 (not deployed) warns', () => {
    expect(section).toMatch(/res\.status === 404\) \{\s+console\.warn/)
  })
})
