import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { commitCountries } from './country-batch.ts'

Deno.test('drains 244 eligible countries without a single long transaction', async () => {
  const pending = Array.from({ length: 244 }, (_, i) => i)
  const expected = [...pending]
  const limits: number[] = []
  const result = await commitCountries(250, async limit => {
    limits.push(limit)
    return { data: pending.splice(0, limit), error: null, circuitOpen: false }
  })
  assertEquals(result.data, expected)
  assertEquals(limits, Array(10).fill(25))
})

Deno.test('stops on short reads and respects the remaining limit', async () => {
  for (const available of [0, 12, 26, 90]) {
    const pending = Array(available).fill(1)
    let count = 0
    const result = await commitCountries(27, async limit => {
      count++
      return { data: pending.splice(0, limit), error: null, circuitOpen: false }
    })
    assertEquals(count, available < 25 ? 1 : 2)
    assertEquals(result.data?.length, Math.min(27, available))
  }
})

Deno.test('propagates later errors and open circuits without further writes', async () => {
  for (const circuitOpen of [true, false]) {
    let calls = 0
    const failure = { data: null, error: { message: 'blocked' }, circuitOpen }
    const result = await commitCountries(250, async limit => ++calls === 1
      ? { data: Array(limit).fill(1), error: null, circuitOpen: false }
      : failure)
    assertEquals(result, { ...failure, data: Array(25).fill(1) })
    assertEquals(calls, 2)
  }
})

Deno.test('rejects invalid limits before writing', async () => {
  for (const limit of [NaN, -1, 0, 501, Infinity, 2.5]) {
    const result = await commitCountries(limit, async () => { throw new Error('unexpected write') })
    assertEquals(result.error?.message, 'Invalid country batch size')
  }
})

Deno.test('does not acknowledge any rows from an erroneous or unknown chunk', async () => {
  for (const circuitOpen of [true, false]) {
    const failure = { data: [999], error: { message: 'unknown chunk outcome' }, circuitOpen }
    const first = await commitCountries(50, async () => failure)
    assertEquals(first, { ...failure, data: null })
    let calls = 0
    const result = await commitCountries(75, async limit => ++calls <= 2
      ? { data: Array(limit).fill(calls), error: null, circuitOpen: false }
      : failure)
    assertEquals(result.data, [...Array(25).fill(1), ...Array(25).fill(2)])
    assertEquals(result.error, failure.error)
    assertEquals(result.circuitOpen, circuitOpen)
    assertEquals(calls, 3)
  }
})
