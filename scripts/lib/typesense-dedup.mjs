// Pure scoring for Typesense-sourced duplicate candidates.
//
// Typesense holds only PUBLIC documents (claim_typesense_search_changes drops
// safety-gated, closed and dead rows), so it cannot see every twin and must
// never auto-merge. Every pair scored here is review-only, and the Postgres
// dedup sweep keeps sole ownership of automatic merges.
//
// run_dedup_review_autoapprove approves open pairs with confidence > 0.70 for
// every type except venue/event/city/personality (which need extra gates).
// So confidence never exceeds 0.70: at 0.75 it auto-merged 8 organization
// pairs on name and city alone (2026-12-20). Re-read that function before
// raising this.

export const MAX_CONFIDENCE = 0.7;
export const MAX_GEO_METRES = 300;
const MIN_KEY_LENGTH = 4;

// Mirrors public.dedup_despace: accents stripped, lowercase, alphanumerics only.
export function despace(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function haversineMetres(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

const hasGeo = (doc) => Number.isFinite(doc?._geoloc?.lat) && Number.isFinite(doc?._geoloc?.lng);

// Returns { arm, confidence, distance_m } or null. A null is a decision: the
// pair is either not a duplicate or not decidable from public fields alone.
export function scorePair(a, b) {
  if (!a?.entityId || !b?.entityId || a.entityId === b.entityId || a.type !== b.type) return null;
  const cityA = despace(a.city);
  if (!cityA || cityA !== despace(b.city)) return null; // cross-city needs an address; Postgres owns that arm
  const ka = despace(a.title);
  const kb = despace(b.title);
  if (Math.min(ka.length, kb.length) < MIN_KEY_LENGTH) return null; // "Bar", "Club": generic names collide
  let arm;
  // "Parrots Pub" vs "Parrots Pub 2": a trailing number marks a branch, not a typo.
  const stem = (k) => k.replace(/[0-9]+$/, '');
  if (ka === kb) arm = 'despace';
  else if (stem(ka) === stem(kb)) return null;
  else if (Math.max(ka.length, kb.length) >= 8 && levenshtein(ka, kb) <= 1) arm = 'typo';
  else return null;

  const distance = hasGeo(a) && hasGeo(b) ? haversineMetres(a._geoloc, b._geoloc) : null;
  // Coordinates may veto: same name far apart in one city is a branch or a move.
  // City-centroid placeholders share a point, so a 0 m distance is not proof.
  if (distance !== null && distance > MAX_GEO_METRES) return null;
  const near = distance !== null && distance > 0 && distance < 150;
  const confidence = arm === 'despace' ? (near ? 0.7 : 0.65) : near ? 0.6 : 0.55;
  return { arm, confidence: Math.min(confidence, MAX_CONFIDENCE), distance_m: distance === null ? null : Math.round(distance) };
}

// Orders a pair so keep/drop is deterministic: the open-pair unique index is
// unordered, and a stable order makes re-runs produce identical rows.
export function orderPair(a, b) {
  return a.entityId < b.entityId ? [a, b] : [b, a];
}
