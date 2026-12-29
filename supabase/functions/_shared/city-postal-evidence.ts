/**
 * Correo Argentino's official CPA format: province letter, 4 locality digits,
 * 3 delivery-area letters. The old 4-digit CP no longer receives updates, but
 * remains a historical locality code. Keep the 5-character CPA locality prefix
 * as city metadata, never confuse it with a complete address-level CPA.
 * https://www.correoargentino.com.ar/formularios/cpa
 * https://www.correoargentino.com.ar/5-sobre-la-informacion-que-brinda-correo-oficial
 *
 * This is an exact value-shape guard only; it does not establish that a code
 * belongs to a specific city. Existing non-AR extraction is unchanged.
 */
export function cityPostalEvidence(countryCode: string | null | undefined, values: string[] | undefined): { accepted: string[]; rejected: string[] } {
  const accepted: string[] = [];
  const rejected: string[] = [];
  for (const value of values ?? []) {
    if (countryCode === 'AR' && !/^([0-9]{4}|[A-HJ-NP-Z][0-9]{4}([A-Z]{3})?)$/i.test(value.trim())) {
      rejected.push(value);
    } else {
      accepted.push(value);
    }
  }
  return { accepted, rejected };
}
