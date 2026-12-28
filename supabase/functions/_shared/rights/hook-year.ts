// Country hooks state a legal year in prose ("Same-sex marriage legal since 2021").
// The year came from a language model and was never compared with the rights data
// next to it: Switzerland said 2021 (the vote), the law applies since 1 July 2022.
// Used by the country page, the crawler page and the editorial pipeline.

export interface CountryRights {
  lgbti_same_sex_unions?: unknown
  lgbti_criminalization?: unknown
}

type JsonMap = Record<string, unknown>

function asMap(value: unknown): JsonMap {
  if (typeof value === 'string') {
    try { return asMap(JSON.parse(value)) } catch { return {} }
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonMap : {}
}

/** ILGA stores 0 where no year is known. */
function year(value: unknown): number | null {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1000 && n <= 2999 ? n : null
}

const YEAR = /\b(?:1[789]|20)\d{2}\b/g
// Another event than the start of the law, or no recognition at all: the year is
// not comparable with the "since" value.
const OTHER_EVENT = /\b(?:vote[ds]?|voters|referendum|plebiscite|passed|approved|adopted|signed|ruling|ruled|court|ban|bans|banned|prohibited|outlawed|criminali[sz]ed|illegal)\b/i

/** Years since which the claimed right applies in the whole country, or null for no legal claim. */
function yearsInForce(hook: string, rights: CountryRights): number[] | null {
  const unions = asMap(rights.lgbti_same_sex_unions)
  const only = (...values: unknown[]) => values.map(year).filter((y): y is number => y !== null)
  const claims: number[][] = []
  if (/\bmarriages?\b/i.test(hook)) claims.push(unions.marriage === 'Yes' ? only(unions.marriage_since) : [])
  if (/\b(?:unions?|partnerships?)\b/i.test(hook)) {
    claims.push(['Yes', 'Varies'].includes(String(unions.civil_union)) ? only(unions.civil_union_since) : [])
  }
  if (/\b(?:same-sex (?:activity|relations|acts|intimacy)|homosexuality|decriminali[sz]\w*)\b/i.test(hook)) {
    const law = asMap(rights.lgbti_criminalization)
    claims.push(law.legal === true ? only(law.decrim_year_1, law.decrim_year_2) : [])
  }
  return claims.length ? claims.flat() : null
}

/**
 * The hook with a legal year that matches the structured rights data.
 * "since <year>" is corrected; a legal year the data cannot confirm removes the hook.
 */
export function hookWithCurrentLegalYear(
  hook: string | null | undefined,
  rights: CountryRights,
): string | null {
  const text = hook?.trim() || null
  const stated = text?.match(YEAR)
  if (!text || !stated || OTHER_EVENT.test(text)) return text
  const valid = yearsInForce(text, rights)
  if (valid === null || stated.every((y) => valid.includes(Number(y)))) return text
  if (stated.length > 1 || !valid.length || !/\bsince (?:1[789]|20)\d{2}\b/i.test(text)) return null
  // Several rights in one sentence share one year: no single right answer.
  if (/\bmarriages?\b/i.test(text) && /\b(?:unions?|partnerships?)\b/i.test(text)) return null
  return text.replace(YEAR, String(Math.max(...valid)))
}
