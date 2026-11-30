// When the place audit already reported a subdivision conflict ('review'), a district-like
// class beside a settlement class is the conflict itself, not evidence against it.
const SUBDIVISION_LABEL = /\b(district|area of|neighbou?rhood|quarter|borough|ward|suburb|section|barrio|bairro|colonia)\b/i

export function decideIdentity(e: { classVerdict: string; labels: string[]; coordinatesVerified: boolean; countryMatch: boolean; nameMatch: boolean; auditStatus: string }): 'settlement' | 'refused' | 'undetermined' {
  if (e.classVerdict === 'undetermined') return 'undetermined'
  const subdivisionConflict = e.auditStatus === 'review' && e.labels.some((l) => SUBDIVISION_LABEL.test(l))
  return e.classVerdict === 'settlement' && e.coordinatesVerified && e.countryMatch && e.nameMatch && !subdivisionConflict ? 'settlement' : 'refused'
}
