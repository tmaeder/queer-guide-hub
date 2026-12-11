import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { automationRunId } from './run-id.ts'

const req = (h?: string) =>
  new Request('https://x.test/fn', { method: 'POST', headers: h ? { 'X-Automation-Run-Id': h } : {} })

Deno.test('the body run_id wins, as the legacy cron sent it', () => {
  assertEquals(automationRunId({ run_id: 7 }, req('9')), 7)
})

Deno.test('the job runtime header is used when the body has none', () => {
  assertEquals(automationRunId({ batch: 8 }, req('12345')), 12345)
})

Deno.test('a malformed or missing id is no id', () => {
  for (const h of ['0', '-3', '1.5', 'abc', '12 3', '99999999999999999999']) {
    assertEquals(automationRunId({}, req(h)), null, h)
  }
  assertEquals(automationRunId({}, req()), null)
  assertEquals(automationRunId({ run_id: '5' }, req()), null)
})
