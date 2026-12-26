// ILGA's same-sex union entry, mapped to what `countries.lgbti_same_sex_unions` stores.
//
// ILGA gives marriage two dates. The first is where it started, the second when it applied to the
// whole country; the second is empty when both are the same. Only the first was imported, so the
// United States read "since 2004" (Massachusetts) instead of 2015 (Obergefell v. Hodges). Measured
// 2026-12-26: four of 239 countries have two dates (US 2004/2015, CA 2003/2005, MX 2009/2022,
// GB 2014/2020).

type Named = { name?: string | null } | null
export interface IlgaUnionEntry {
  summary_type?: Named
  marriage_type?: Named
  marriage_critical_date_1?: number | string | null
  marriage_critical_date_2?: number | string | null
  civil_type?: Named
  civil_critical_date_1?: number | string | null
}

export function mapSsuFull(entry: IlgaUnionEntry | null | undefined): Record<string, unknown> {
  if (!entry) return {}
  const marriage = entry.marriage_type?.name || null
  const first = entry.marriage_critical_date_1 || null
  // Without marriage everywhere, a single date can only be the first region's.
  const nationwide = entry.marriage_critical_date_2 || (marriage === 'Yes' ? first : null)
  return {
    summary: entry.summary_type?.name || null,
    marriage,
    /** Applies to the whole country since this year. */
    marriage_since: nationwide,
    /** First region, only when that was earlier than the whole country. */
    marriage_first_region_since: first && first !== nationwide ? first : null,
    civil_union: entry.civil_type?.name || null,
    civil_union_since: entry.civil_critical_date_1 || null,
  }
}
