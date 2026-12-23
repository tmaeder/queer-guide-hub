import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { CITY_STAGES, runCityStages } from './runner.ts'

Deno.test('city dedup asks for a batch that fits its 30 s stage budget', () => {
  const dedup = CITY_STAGES.find(s => s.name === 'dedup')!
  assertEquals(dedup.body, { targetTable: 'cities', batch_size: 8 })
})

Deno.test('a failing stage stops the run before commit', async () => {
  const seen: string[] = []
  const r = await runCityStages(async stage => {
    seen.push(stage.name)
    return stage.name === 'dedup' ? { success: false } : { success: true }
  })
  assertEquals(seen, ['normalize', 'validate', 'dedup'])
  assertEquals(r.error, 'dedup: stage reported failures')
})
