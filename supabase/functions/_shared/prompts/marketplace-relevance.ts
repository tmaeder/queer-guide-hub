import { MARKETPLACE_RELEVANCE_POLICY } from '../marketplace-relevance-policy.ts'

// Marketplace LGBTQ+ relevance scoring — batch prompt.
//
// Fixes the miscalibration that scored gay kink/fetish gear (Pig Snout, COLT
// wristband, jockstraps, hanky-code laces) at 0.00 because they weren't
// explicitly "rainbow/pride" themed. For an adult LGBTQ+ (largely gay/queer)
// marketplace, evidenced kink/fetish functions and explicit LGBTQ+ product
// themes are highly relevant. Brand names and generic queer-coded marketing
// alone do not establish that connection for ordinary products.

export const MARKETPLACE_RELEVANCE_SYSTEM = `You score marketplace audience fit.
${MARKETPLACE_RELEVANCE_POLICY}
Return JSON only: [{"i": <input index>, "s": <audience-fit score 0-1>}], one per input item in the same order. No prose or markdown.`

export interface RelevanceItem {
  i: number
  title: string
  brand?: string | null
  category?: string | null
  description?: string | null
}

export function buildMarketplaceRelevanceUserPrompt(items: RelevanceItem[]): string {
  const lines = items.map((it) => {
    const parts = [`#${it.i}`, `title: ${it.title}`]
    if (it.brand) parts.push(`brand: ${it.brand}`)
    if (it.category) parts.push(`category: ${it.category}`)
    if (it.description) parts.push(`desc: ${it.description.slice(0, 200)}`)
    return parts.join(' | ')
  })
  return `Score these ${items.length} products. Return the JSON array only.\n\n${lines.join('\n')}`
}

/** Reject malformed batches rather than coercing scores or guessing row identity. */
export function parseMarketplaceRelevance(content: string, expectedCount: number): Map<number, number> {
  if (!Number.isInteger(expectedCount) || expectedCount < 1 || expectedCount > 25 || typeof content !== 'string' || content.length > 65536) throw new Error('Invalid relevance batch')
  const out = new Map<number, number>()
  let text = content.trim()
  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)```$/)
  if (fence) text = fence[1].trim()
  let arr: unknown
  try {
    arr = JSON.parse(text)
  } catch {
    throw new Error('Invalid relevance JSON')
  }
  if (!Array.isArray(arr) || arr.length > expectedCount) throw new Error('Invalid relevance batch size')
  for (const row of arr) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid relevance row')
    const { i, s } = row as Record<string, unknown>
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= expectedCount || out.has(i) ||
      typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > 1) throw new Error('Invalid relevance score or index')
    out.set(i, s)
  }
  return out
}
