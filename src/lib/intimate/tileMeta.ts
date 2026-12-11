/** "Vers top · 25–29": role first (what people scan for), then age band. */
export function tileMeta(card: { age_band?: string | null; role?: string[] | null }): string {
  const roles = (card.role ?? []).map((r) => r.replace(/-/g, ' ')).join(', ');
  const role = roles ? roles.charAt(0).toUpperCase() + roles.slice(1) : '';
  const age = card.age_band ? card.age_band.replace('-', '–') : '';
  return [role, age].filter(Boolean).join(' · ');
}

/** "Bear · 182 cm": the body line under the role/age line. */
export function deckBodyLine(card: {
  body_type?: string | null;
  height_cm?: number | null;
}): string {
  const body = card.body_type
    ? card.body_type.charAt(0).toUpperCase() + card.body_type.slice(1).replace(/[-_]/g, ' ')
    : '';
  const height = card.height_cm ? `${card.height_cm} cm` : '';
  return [body, height].filter(Boolean).join(' · ');
}
