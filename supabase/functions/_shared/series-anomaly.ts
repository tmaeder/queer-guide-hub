import type { NormalizedItem } from './source-adapter.ts'

const LONG_MS = 20 * 3_600_000
const MIN_OVERLAPS = 3

const fold = (value: unknown) => String(value ?? '').trim().toLowerCase()

/**
 * Dates of one series that each claim to last until after the next one starts.
 *
 * In December 2026 one publisher gave every weekly swimming session the end date of the whole
 * season, and about 450 wrong time spans were published. A single span looks like a festival; only
 * the series shows the defect. So it is checked where a source hands over its batch, for every
 * source, and the affected dates are blocked under one code instead of reviewed one by one.
 *
 * Measured on 2026-12-26 over 53,986 staged events from 45 days: among titled events the rule
 * matched that series and no other. A limit on the NUMBER of dates was measured too and left out:
 * a real weekly bingo has 532.
 *
 * Returns the source ids to block. Correct, short dates of the same series are not affected.
 */
export function overlappingSeriesSpans(
  items: Pick<NormalizedItem, 'sourceId' | 'name' | 'venue_name' | 'location' | 'dates'>[],
): Set<string> {
  const groups = new Map<string, { id: string; start: number; end: number }[]>()
  for (const item of items) {
    const title = fold(item.name)
    const start = Date.parse(item.dates?.start ?? '')
    const end = Date.parse(item.dates?.end ?? '')
    if (!title || !Number.isFinite(start) || !(end - start > LONG_MS)) continue
    const key = JSON.stringify([title, fold(item.venue_name), fold(item.location?.city)])
    const group = groups.get(key) ?? []
    group.push({ id: item.sourceId, start, end })
    groups.set(key, group)
  }
  const blocked = new Set<string>()
  for (const group of groups.values()) {
    const spans = group.sort((a, b) => a.start - b.start)
    const overlaps = spans.filter((span, i) => {
      const next = spans[i + 1]
      return !!next && next.start > span.start && next.start < span.end
    }).length
    if (overlaps >= MIN_OVERLAPS) for (const span of spans) blocked.add(span.id)
  }
  return blocked
}

/** Records the finding in each affected item's source contract; pipeline-validate rejects on it. */
export function flagSeriesAnomalies(source: string, items: NormalizedItem[]): number {
  const blocked = overlappingSeriesSpans(items)
  if (!blocked.size) return 0
  let example = ''
  for (const item of items) {
    if (!blocked.has(item.sourceId)) continue
    example ||= item.name
    const contract = (item.metadata?.source_contract ?? {}) as { errors?: string[]; warnings?: string[] }
    item.metadata = {
      ...item.metadata,
      source_contract: {
        version: 1,
        errors: [...new Set([...(contract.errors ?? []), 'E_SERIES_OVERLAPPING_SPANS'])],
        warnings: contract.warnings ?? [],
      },
    }
  }
  console.warn(`${source}: blocked ${blocked.size} dates with overlapping series spans, e.g. "${example}"`)
  return blocked.size
}
