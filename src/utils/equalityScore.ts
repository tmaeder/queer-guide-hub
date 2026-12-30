/**
 * Equality Score Calculator
 * Calculates a 0-100 score from ILGA LGBTI data stored on country rows.
 * Higher = more equal rights. Used for display and sorting.
 *
 * Tier cutoffs are the single source of truth — getScoreLabel,
 * getScoreRingColor, and tierForScore all derive
 * from EQUALITY_TIER_CUTOFFS so a change here flows everywhere.
 */

export interface EqualityScoreBreakdown {
  score: number;
  /**
   * The tier itself. Carried alongside the label so a caller that needs to
   * translate, filter or style by tier does not have to match the English
   * `label` back to one — see EQUALITY_TIER_I18N_KEY.
   */
  tier: EqualityTier;
  label: string;
  color: string;
  bgColor: string;
}

export type EqualityTier = 'very-high' | 'high' | 'moderate' | 'low' | 'very-low' | 'unknown';

export const EQUALITY_TIERS: readonly EqualityTier[] = [
  'very-high',
  'high',
  'moderate',
  'low',
  'very-low',
  'unknown',
];

/**
 * Score thresholds in descending order. The tier at index i applies when
 * `score >= EQUALITY_TIER_CUTOFFS[i]`. Null/undefined → "unknown".
 */
export const EQUALITY_TIER_CUTOFFS: ReadonlyArray<{ tier: EqualityTier; min: number }> = [
  { tier: 'very-high', min: 80 },
  { tier: 'high', min: 60 },
  { tier: 'moderate', min: 40 },
  { tier: 'low', min: 20 },
  { tier: 'very-low', min: 0 },
];

/**
 * The ONE tier→word map. /cities carried a second copy for as long as
 * EqualityChip has existed; the two agreed on five tiers and disagreed on
 * `unknown` — 'No Data' here against 'No data' there — and both strings
 * rendered, so the same city read differently depending on which surface you
 * were on. Resolved toward 'No data': this module already spells it that way in
 * ten other places (parseSsuSummary, parseProtection), and the translated form
 * these labels resolve to, `trips.safety.scoreLabel.noData`, is "No data" too.
 * 'No Data' was the outlier in its own file.
 *
 * Sentence case, matching `trips.safety.scoreLabel` in en.json word for word.
 * That was the THIRD spelling of this vocabulary: these strings are the
 * defaultValue behind those keys, so a surface WITH a translation rendered
 * "Very high" while one without a key — /cities, the home city cards — rendered
 * "Very High" from the same tier. Only `very-high` and `very-low` actually
 * differed; the other four already agreed, which is what kept it unnoticed.
 *
 * The code moved rather than en.json, because en.json is the form ten other
 * locales were translated against, and because sentence case is what this file
 * already used for `unknown` and what the repo's copy voice calls for.
 *
 * Anything that renders a tier word reads THIS map. Adding a tier means adding
 * a row here and in EQUALITY_TIER_I18N_KEY, and giving it an en.json entry;
 * the drift tests fail on any of the three being missing or disagreeing.
 */
export const EQUALITY_TIER_LABEL: Record<EqualityTier, string> = {
  'very-high': 'Very high',
  high: 'High',
  moderate: 'Moderate',
  low: 'Low',
  'very-low': 'Very low',
  unknown: 'No data',
};

/**
 * i18n key suffix per tier, for `trips.safety.scoreLabel.<key>`.
 *
 * It keys on the TIER, not on the English label, and that is the whole point.
 * SafetyVerdict and TripSafetyBriefing each carried their own private
 * `label → key` lookup over the strings above, both ending `?? 'noData'`. That
 * fallback is silent, so editing a label — exactly what this commit does — turns
 * a real tier into "No data" on a safety surface with nothing failing. A
 * criminalising country whose tier word had drifted would have rendered as
 * missing data rather than as very low.
 */
export const EQUALITY_TIER_I18N_KEY: Record<EqualityTier, string> = {
  'very-high': 'veryHigh',
  high: 'high',
  moderate: 'moderate',
  low: 'low',
  'very-low': 'veryLow',
  unknown: 'noData',
};

export function tierForScore(score: number | null | undefined): EqualityTier {
  if (score == null) return 'unknown';
  for (const { tier, min } of EQUALITY_TIER_CUTOFFS) {
    if (score >= min) return tier;
  }
  return 'very-low';
}

const TIER_LABEL_COLOR: Record<EqualityTier, { color: string; bgColor: string }> = {
  'very-high': { color: '#15803d', bgColor: '#dcfce7' },
  high: { color: '#65a30d', bgColor: '#ecfccb' },
  moderate: { color: '#ca8a04', bgColor: '#fef9c3' },
  low: { color: '#ea580c', bgColor: '#fff7ed' },
  'very-low': { color: '#dc2626', bgColor: '#fef2f2' },
  unknown: { color: '#6b7280', bgColor: '#f3f4f6' },
};

const TIER_RING_COLOR: Record<EqualityTier, string> = {
  'very-high': '#22c55e',
  high: '#84cc16',
  moderate: '#eab308',
  low: '#f97316',
  'very-low': '#ef4444',
  unknown: '#d1d5db',
};

export function getScoreLabel(score: number | null | undefined): EqualityScoreBreakdown {
  const tier = tierForScore(score);
  const { color, bgColor } = TIER_LABEL_COLOR[tier];
  return {
    score: score ?? 0,
    tier,
    label: EQUALITY_TIER_LABEL[tier],
    color,
    bgColor,
  };
}

/** The functional-scale colour for a tier, for callers that hold a TIER rather
 *  than a score (e.g. the rights table's verdict buckets). Same palette as
 *  getScoreRingColor, so a dot and a bar on one row cannot disagree. */
export function getTierRingColor(tier: EqualityTier): string {
  return TIER_RING_COLOR[tier];
}

export function getScoreRingColor(score: number | null | undefined): string {
  return TIER_RING_COLOR[tierForScore(score)];
}

/** Parse SSU JSON string to get summary */
export function parseSsuSummary(ssu: string | null | undefined): string {
  if (!ssu) return 'No data';
  try {
    const parsed = JSON.parse(ssu);
    return parsed.summary || 'No data';
  } catch {
    return ssu;
  }
}

/** Parse SSU JSON string to get full details */
export function parseSsuDetails(ssu: string | null | undefined): {
  summary: string;
  marriage: string | null;
  /** Applies to the whole country since this year. */
  marriage_since: string | null;
  /** The first region, when that was earlier. */
  marriage_first_region_since: string | null;
  civil_union: string | null;
  civil_union_since: string | null;
} {
  if (!ssu)
    return {
      summary: 'No data',
      marriage: null,
      marriage_since: null,
      marriage_first_region_since: null,
      civil_union: null,
      civil_union_since: null,
    };
  try {
    const parsed = JSON.parse(ssu);
    return {
      summary: parsed.summary || 'No data',
      marriage: parsed.marriage || null,
      marriage_since: parsed.marriage_since || null,
      marriage_first_region_since: parsed.marriage_first_region_since || null,
      civil_union: parsed.civil_union || null,
      civil_union_since: parsed.civil_union_since || null,
    };
  } catch {
    return {
      summary: ssu,
      marriage: null,
      marriage_since: null,
      marriage_first_region_since: null,
      civil_union: null,
      civil_union_since: null,
    };
  }
}

/**
 * Strict criminalization check. Mirrors the DB predicate
 * `location_is_high_risk` that drives the safety layer — keep the two in sync.
 *
 * That predicate is a two-arm OR, and this function only implemented the first
 * arm until 2026-08-07:
 *
 *   (co.lgbti_criminalization->>'legal') = 'false'
 *   or lower(coalesce(co.lgbti_criminalization->>'death_penalty','')) = 'yes'
 *
 * On today's data the second arm is redundant — all 7 death-penalty countries
 * also carry `legal: false`, so the gap selects 0 rows and no user has ever
 * seen a wrong answer from it. It is implemented anyway because the comment
 * claimed parity it did not have, and the row that breaks the coincidence
 * (a jurisdiction ILGA records as death-penalty without an explicit `legal`
 * flag) would silently un-gate a country rather than fail loudly.
 */
export function isCriminalized(crim: Record<string, unknown> | null | undefined): boolean {
  if (!crim) return false;
  if (crim.legal === false) return true;
  return /^yes$/i.test(String(crim.death_penalty ?? '').trim());
}

/**
 * Broad criminalization check: any recorded signal (illegal, death penalty,
 * prison term, or a named penalty). Deliberately wider than `isCriminalized`
 * — use for cautious display copy (legality badges), never for the safety
 * gate itself.
 */
export function hasAnyCriminalizationSignal(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;
  const c = input as Record<string, unknown>;
  // Schema (countries.lgbti_criminalization): { legal: boolean, penalty: string,
  // death_penalty: 'Yes'|'No', max_prison: string|null, ... }
  if (c.legal === false) return true;
  if (typeof c.death_penalty === 'string' && /^yes$/i.test(c.death_penalty)) return true;
  if (typeof c.max_prison === 'string' && !/^(no|none|0)$/i.test(c.max_prison)) return true;
  if (typeof c.penalty === 'string' && c.penalty && !/^no criminali[sz]ation$/i.test(c.penalty))
    return true;
  return false;
}

/**
 * How exposed someone is to a capital penalty, in three states.
 *
 * ILGA splits this fact across two fields and neither is sufficient alone:
 *
 *   Yemen     death_penalty 'Yes'                penalty 'Death Penalty'
 *   Nigeria   death_penalty 'Yes'                penalty '10 years to life in prison'
 *   Qatar     death_penalty 'No legal certainty' penalty 'Death Penalty (possible)'
 *
 * Nigeria rules out reading `penalty` alone; Afghanistan, Pakistan, Qatar,
 * Somalia and the UAE rule out reading `death_penalty` alone. Those five are
 * why this exists: `hasDeathPenalty` tested only `death_penalty`, so
 * 'No legal certainty' — ILGA explicitly recording that it does not know —
 * came back `false`, exactly as if ILGA had said "No". `/tags/rights-by-country` therefore
 * reported 7 countries where the source says death is possible in 12, and
 * `useTripSafety` rated Afghanistan `high` rather than `critical`.
 *
 * `'possible'` must never render as a confirmed claim and must never render as
 * silence. Absence of certainty is not a negative finding.
 */
export type DeathPenaltyRisk = 'confirmed' | 'possible' | 'none';

export function deathPenaltyRisk(
  crim: Record<string, unknown> | null | undefined,
): DeathPenaltyRisk {
  if (!crim) return 'none';
  const dp = String(crim.death_penalty ?? '').trim();
  // Checked first: Nigeria is 'Yes' while its penalty text names only prison.
  if (/^yes$/i.test(dp) || /death/i.test(dp)) return 'confirmed';
  if (/no legal certainty/i.test(dp)) return 'possible';
  return /death/i.test(String(crim.penalty ?? '')) ? 'possible' : 'none';
}

/**
 * Confirmed capital penalty only. Use where the UI states it as a fact.
 * For "should this reader be warned", use `deathPenaltyRisk() !== 'none'`.
 */
export function hasDeathPenalty(crim: Record<string, unknown> | null | undefined): boolean {
  return deathPenaltyRisk(crim) === 'confirmed';
}

/** Get protection status string for a specific dimension */
export function getProtectionStatus(input: unknown): {
  so: string;
  gi: string;
  ge: string;
  sc: string;
} {
  if (!input || typeof input !== 'object')
    return { so: 'No data', gi: 'No data', ge: 'No data', sc: 'No data' };
  const protection = input as Record<string, unknown>;
  return {
    so: String(protection.so || 'No data'),
    gi: String(protection.gi || 'No data'),
    ge: String(protection.ge || 'No data'),
    sc: String(protection.sc || 'No data'),
  };
}
