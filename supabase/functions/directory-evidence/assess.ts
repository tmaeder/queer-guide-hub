export interface Candidate {
  name: string
  website: string | null
  city: string | null
  kind: string
  entity_id: string
  revision: number
  modified: string
}

export function officialSource(value: string | null) {
  try {
    const url = new URL(value ?? '')
    if (url.username.length || url.password.length) return null
    if (url.protocol !== 'https:' || url.port || /(^|\.)gays-cruising\.com$/i.test(url.hostname) ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || /\.(local|internal|test)$/i.test(url.hostname)) return null
    url.search = ''
    url.hash = ''
    return url.href
  } catch {
    return null
  }
}

export function verdict(item: Candidate, page: string, answer: Record<string, unknown>) {
  const quote = typeof answer.quote === 'string' ? answer.quote.trim() : ''
  const basis = String(answer.basis)
  const evidence = { source: item.website, quote: page.includes(quote) ? quote.slice(0, 500) : '', basis }
  const lower = page.toLowerCase()
  const identity = item.city && lower.includes(item.city.toLowerCase()) &&
    lower.includes(item.name.toLowerCase())
  if (identity && answer.same_entity === true && answer.conflict === false &&
      ['audience', 'partnership', 'series', 'certification'].includes(basis) &&
      quote.length <= 500 && page.includes(quote) &&
      /\b(lgbt\w*|queer\w*|gay|lesbian\w*|schwul\w*|lesbisch\w*|transgender)\b/i.test(quote) &&
      !/friendly|freundlich|all welcome|diversity/i.test(quote)) {
    return { ...evidence, verdict: 'supported' }
  }
  if (identity && answer.same_entity === true && basis === 'irrelevant' && answer.conflict === false &&
      !/lgbt|queer|\bgay\b|lesbian|schwul|lesbisch|transgender/i.test(page)) {
    return { ...evidence, verdict: 'unsupported' }
  }
  return { ...evidence, verdict: 'review' }
}
