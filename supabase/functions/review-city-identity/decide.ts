// When the place audit already reported a subdivision conflict ('review'), a district-like
// class beside a settlement class is the conflict itself, not evidence against it.
const SUBDIVISION_LABEL = /\b(district|area of|neighbou?rhood|quarter|borough|ward|suburb|section|barrio|bairro|colonia)\b/i

const FORMER_LABEL = /^(former|historical|defunct|dissolved)\b|\bghost town\b|\babandoned\b/i

export function decideIdentity(e: { classVerdict: string; labels: string[]; coordinatesVerified: boolean; countryMatch: boolean; nameMatch: boolean; auditStatus: string }): 'settlement' | 'refused' | 'undetermined' {
  if (e.classVerdict === 'undetermined') return 'undetermined'
  const subdivisionConflict = e.auditStatus === 'review' && e.labels.some((l) => SUBDIVISION_LABEL.test(l))
  // "former municipality" passes the shared guard on the word municipality; a dissolved
  // unit is not a current city (Sainte-Luce-sur-Mer, 2026-11-30).
  const dissolved = e.labels.some((l) => FORMER_LABEL.test(l))
  return e.classVerdict === 'settlement' && e.coordinatesVerified && e.countryMatch && e.nameMatch && !subdivisionConflict && !dissolved ? 'settlement' : 'refused'
}

// Stored names often carry a qualifier Wikidata labels do not: "Ciudad Guayana (Puerto
// Ordaz)", "Whittier, Kalifornien, USA". The head is tried as well; coordinates within
// 10 km and the country must still agree, which is what rules out a namesake.
export function nameVariants(name: string): string[] {
  const out = new Set([name.trim()])
  const noParen = name.replace(/\s*\([^)]*\)\s*$/, '').trim()
  if (noParen) out.add(noParen)
  const head = name.split(',')[0].trim()
  if (head) out.add(head)
  return [...out]
}

/** A run failed only when cities could not be saved and none was. */
export function runFailed(s: { record_failed: number; settled: number; refused: number; no_identity: number }): boolean {
  return s.record_failed > 0 && s.settled + s.refused + s.no_identity === 0
}
