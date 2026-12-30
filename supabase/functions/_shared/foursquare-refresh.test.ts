import { assertEquals } from 'jsr:@std/assert@1.0.19'
import {
  FOURSQUARE_REFRESH_TERMINAL_DISPOSITIONS,
  normalizeFoursquarePlace,
} from './foursquare.ts'
import { writeToStaging, type RawItem, type SourceAdapter } from './source-adapter.ts'

function stagedClient(initial: Record<string, unknown>) {
  const row = structuredClone(initial)
  const client = {
    from(table: string) {
      assertEquals(table, 'ingestion_staging')
      return {
        select() {
          return {
            eq() { return this },
            order() { return this },
            limit() { return this },
            maybeSingle() { return Promise.resolve({ data: structuredClone(row), error: null }) },
          }
        },
        update(values: Record<string, unknown>) {
          return {
            eq(field: string, id: string) {
              assertEquals(field, 'id')
              assertEquals(id, row.id)
              Object.assign(row, values)
              return Promise.resolve({ error: null })
            },
          }
        },
        insert() { throw new Error('An existing discovery must not be inserted again') },
      }
    },
  } as unknown as Parameters<typeof writeToStaging>[0]
  return { client, row }
}

function discovery(term: string): RawItem {
  return {
    sourceId: 'reviewed-place',
    data: {
      name: 'Reviewed community bar',
      categories: [{ name: 'Gay Bar' }],
      _search_term: term,
      _requires_editorial_review: true,
    },
  }
}

function adapter(name: 'foursquare' | 'foursquare_os'): SourceAdapter {
  return {
    name,
    entityType: 'venue',
    fetch: () => Promise.resolve([]),
    normalize: (raw) => normalizeFoursquarePlace(raw, name),
    getSourceId: (raw) => raw.sourceId,
  }
}

const config = {
  batchSize: 10,
  targetTable: 'venues',
  refresh: true,
  refreshTerminalDispositions: FOURSQUARE_REFRESH_TERMINAL_DISPOSITIONS,
}

for (const source of ['foursquare', 'foursquare_os'] as const) {
  Deno.test(`${source} refreshes captures without reopening an operator rejection`, async () => {
    const original = discovery('gay bar')
    const review = {
      disposition: 'rejected',
      review_status: 'rejected',
      reviewed_by: 'operator-fixture',
      reviewed_at: '2026-11-17T23:59:43.327683Z',
      review_notes: 'Already covered by the existing canonical venue',
      error_message: 'duplicate_coverage',
    }
    const { client, row } = stagedClient({
      id: 'staging-fixture',
      raw_data: original.data,
      normalized_data: normalizeFoursquarePlace(original, source),
      ...review,
    })

    for (const next of [discovery('queer'), original]) {
      assertEquals(await writeToStaging(client, adapter(source), [next], config), 1)
      assertEquals(row.raw_data, next.data)
      assertEquals(row.normalized_data, normalizeFoursquarePlace(next, source))
      for (const [key, value] of Object.entries(review)) assertEquals(row[key], value, key)
    }
  })
}

for (const disposition of ['committed', 'inserted', 'updated']) {
  Deno.test(`Foursquare still reopens a changed ${disposition} record for commit`, async () => {
    const original = discovery('gay bar')
    const next = discovery('queer')
    const { client, row } = stagedClient({
      id: 'staging-fixture',
      disposition,
      normalized_data: normalizeFoursquarePlace(original),
      processed_at: '2026-11-17T12:00:00Z',
      error_message: 'previous-diagnostic',
    })

    assertEquals(await writeToStaging(client, adapter('foursquare'), [next], config), 1)
    assertEquals(row.disposition, 'pending')
    assertEquals(row.normalized_data, normalizeFoursquarePlace(next))
    assertEquals(row.processed_at, null)
    assertEquals(row.error_message, null)
  })
}
