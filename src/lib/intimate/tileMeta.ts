import type { IntimateDiscoveryCard } from '@/lib/intimate/types';

/** "Vers top · 25–29": role first (what people scan for), then age band. */
export function tileMeta(card: Pick<IntimateDiscoveryCard, 'age_band' | 'role'>): string {
  const roles = (card.role ?? []).map((r) => r.replace(/-/g, ' ')).join(', ');
  const role = roles ? roles.charAt(0).toUpperCase() + roles.slice(1) : '';
  const age = card.age_band ? card.age_band.replace('-', '–') : '';
  return [role, age].filter(Boolean).join(' · ');
}
