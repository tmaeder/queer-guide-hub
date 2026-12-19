export interface TypesenseDedupDoc {
  entityId?: string;
  type?: string;
  title?: string;
  city?: string;
  _geoloc?: { lat: number; lng: number };
  [key: string]: unknown;
}
export interface TypesenseDedupScore {
  arm: 'despace' | 'typo';
  confidence: number;
  distance_m: number | null;
}
export const MAX_CONFIDENCE: number;
export const MAX_GEO_METRES: number;
export function despace(value: unknown): string;
export function levenshtein(a: string, b: string): number;
export function haversineMetres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number;
export function scorePair(a: TypesenseDedupDoc, b: TypesenseDedupDoc): TypesenseDedupScore | null;
export function orderPair<T extends TypesenseDedupDoc>(a: T, b: T): [T, T];
