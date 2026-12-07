import { useTranslation } from 'react-i18next';
import { Skull, ShieldAlert, ShieldQuestion, ArrowDown } from '@/components/icons';
import { useTripSafety } from '@/hooks/useTripSafety';
import { cn } from '@/lib/utils';
import { useRiskVisual, type OverallRisk } from '@/hooks/useRiskVisual';
import { EQUALITY_TIER_I18N_KEY, getScoreLabel } from '@/utils/equalityScore';
import { LensVerdictSummary } from '@/components/rights/LensVerdictSummary';

interface SafetyVerdictProps {
  countryId: string;
  equalityScore: number | null;
  /** Anchor id of the full rights section to scroll to. */
  rightsHref?: string;
  className?: string;
  /**
   * The country row. When given, a non-criminalising country is summarised by
   * its per-group legal record (with unknowns) instead of one reassuring word:
   * Germany read "Welcoming" while its own record says trans and intersex
   * people have only some protections.
   */
  legalRow?: Record<string, unknown> | null;
  /** ILGA sync date: source freshness, not an editorial check. */
  sourceUpdatedAt?: string | null;
}

const VERDICT_KEY: Record<OverallRisk, string> = {
  low: 'welcoming',
  moderate: 'mixed',
  high: 'caution',
  critical: 'dangerous',
};

const VERDICT_DEFAULT: Record<OverallRisk, string> = {
  low: 'Welcoming',
  moderate: 'Mixed',
  high: 'Use caution',
  critical: 'Dangerous',
};

/**
 * Compact, glanceable LGBTQ+ safety verdict for a single country. The one
 * chromatic element on the country page — reuses the locked risk traffic-light
 * (via useRiskVisual) so it can never drift from the trip safety briefing.
 *
 * Risk is computed by useTripSafety, which is authoritative: death penalty ⇒
 * critical, criminalization ⇒ high, independent of equality_score. A nice
 * editorial hook or a high score can NEVER soften a criminalizing destination.
 */
export function SafetyVerdict({
  countryId,
  equalityScore,
  rightsHref = '#rights',
  className,
  legalRow,
  sourceUpdatedAt,
}: SafetyVerdictProps) {
  const { t, i18n } = useTranslation();
  const report = useTripSafety(countryId ? [countryId] : []);
  const risk = report.overallRisk;
  const visual = useRiskVisual(risk);
  const Icon = visual.Icon;

  /**
   * Until the rows land, this component knows nothing — and the report's empty
   * shape is indistinguishable from "measured, safe". Rendering it produced
   * "Welcoming" on /country/afghanistan directly beneath that page's own
   * death-penalty travel warning, for the full ~30s the query took.
   *
   * So while pending we state no verdict and drop the traffic-light entirely.
   * The equality score still renders: it arrives as a prop from the already
   * loaded country row, so it is real data, not a guess.
   */
  const settled = report.status === 'ready' || report.status === 'idle';

  // Defensive invariant: a criminalizing destination must never read as safe,
  // even if useTripSafety regresses upstream. Outing-safety is load-bearing.
  const effectiveRisk: OverallRisk = report.hasDeathPenaltyRiskDestination
    ? 'critical'
    : report.hasCriminalizedDestination && (risk === 'low' || risk === 'moderate')
      ? 'high'
      : risk;

  const verdictWord = t(
    `country.verdict.${VERDICT_KEY[effectiveRisk]}`,
    VERDICT_DEFAULT[effectiveRisk],
  );
  const criminal = report.hasDeathPenaltyRiskDestination || report.hasCriminalizedDestination;
  // A summary by group replaces the single verdict word wherever the law does
  // not criminalise: the word flattened differences and unknowns.
  const showSplit = settled && !criminal && !!legalRow;
  const synced = sourceUpdatedAt ? new Date(sourceUpdatedAt) : null;
  const syncedLabel =
    synced && !Number.isNaN(synced.getTime())
      ? synced.toLocaleDateString(i18n.language, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : null;
  const scoreInfo = getScoreLabel(equalityScore);
  const tierLabel = t(`trips.safety.scoreLabel.${EQUALITY_TIER_I18N_KEY[scoreInfo.tier]}`, {
    defaultValue: scoreInfo.label,
  });

  return (
    <div
      /* Mirrors `geo-safety-verdict` on GeoSafetyBlock, and exists for the same
         reason: this banner has no locator an e2e can reach. Its eyebrow and
         tier are sibling <p>s, so the only handle was matching their text
         page-wide — and that RACES, because <h1> renders from the page shell
         while this component is still waiting on the country row, so a test
         that waits for the heading and then matches text has nothing to wait
         ON. Measured 1 failure in 6 against prod before this existed. */
      data-testid="country-safety-verdict"
      className={cn(
        'flex flex-col gap-4 rounded-container border p-4',
        showSplit ? 'lg:flex-row lg:items-start' : 'sm:flex-row sm:items-center sm:justify-between',
        !settled && 'bg-surface-container border-border',
        className,
      )}
      style={settled ? { backgroundColor: visual.bg, borderColor: visual.border } : undefined}
    >
      <div className="flex min-w-0 flex-1 items-start gap-4">
        {!showSplit && (
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-element"
            style={
              settled
                ? {
                    color: visual.fg,
                    backgroundColor: 'color-mix(in srgb, currentColor 12%, transparent)',
                  }
                : undefined
            }
          >
            {settled ? (
              <Icon className="h-6 w-6" aria-hidden="true" />
            ) : (
              <ShieldQuestion className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            )}
          </div>
        )}
        <div className="min-w-0 flex-1">
          {!showSplit && (
            <p
              className="text-2xs font-bold uppercase tracking-[0.14em]"
              style={settled ? { color: visual.fg } : undefined}
            >
              {t('country.verdict.eyebrow', 'For LGBTQ+ travelers')}
            </p>
          )}
          {showSplit ? (
            <LensVerdictSummary country={legalRow!} compact />
          ) : (
            <p
              className="text-title font-bold leading-tight"
              style={settled ? { color: visual.fg } : undefined}
            >
              {settled ? verdictWord : t('country.verdict.checking', 'Checking legal status…')}
            </p>
          )}
          {settled && legalRow && (
            <p className="mt-2 text-13 text-muted-foreground">
              {syncedLabel
                ? t(
                    'country.verdict.scopeDated',
                    'National laws, from ILGA data synced {{date}}. Not a guarantee of personal safety.',
                    { date: syncedLabel },
                  )
                : t('country.verdict.scope', 'National laws. Not a guarantee of personal safety.')}
            </p>
          )}
          {settled &&
            (report.hasDeathPenaltyRiskDestination || report.hasCriminalizedDestination) && (
              <p
                className="mt-1 flex items-center gap-1.5 text-13 font-semibold"
                style={{ color: visual.fg }}
              >
                {report.hasDeathPenaltyDestination ? (
                  <>
                    <Skull className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t(
                      'trips.safety.flags.deathPenalty',
                      'Death penalty in effect for same-sex relations',
                    )}
                  </>
                ) : report.hasDeathPenaltyRiskDestination ? (
                  /* Recorded as possible with no legal certainty. Stated as
                   uncertainty rather than as an established penalty — but with
                   the Skull, because the decision it informs is the same one. */
                  <>
                    <Skull className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t(
                      'trips.safety.flags.deathPenaltyPossible',
                      'Death penalty possible for same-sex relations. No legal certainty.',
                    )}
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t('trips.safety.flags.criminalized', 'Same-sex relations are criminalized')}
                  </>
                )}
              </p>
            )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 lg:flex-col lg:items-start">
        <div>
          <p className="text-2xs uppercase tracking-[0.12em] text-muted-foreground">
            {t('country.verdict.legalEquality', 'Legal equality')}
          </p>
          {/* The composite 0-100 figure was retired from the reader-facing
              pages: it read as a precise measurement of a country's safety
              when it is a roll-up of legal flags. The tier is the verdict. */}
          <p className="text-15 font-bold leading-snug text-foreground">{tierLabel}</p>
        </div>
        <a
          href={rightsHref}
          className="inline-flex min-h-11 items-center gap-1 text-13 font-semibold no-underline hover:underline"
          style={settled ? { color: visual.fg } : undefined}
        >
          {t('country.section.rights', 'Rights & safety')}
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

export default SafetyVerdict;
