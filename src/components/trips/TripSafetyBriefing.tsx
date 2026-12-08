import { useMemo, useState } from 'react';
import {
  Shield,
  ShieldAlert,
  Skull,
  AlertTriangle,
  ChevronDown,
  MapPin,
  Info,
  ExternalLink,
} from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useTripSafety, worstCountryOf, type TripSafetyReport } from '@/hooks/useTripSafety';
import { DiscreetModePrompt } from '@/components/safety/DiscreetModePrompt';
import { useRiskVisual } from '@/hooks/useRiskVisual';
import { TripNewsSection } from './TripNewsSection';
import { AiSafetyNarrativeCard } from './AiSafetyNarrativeCard';
import {
  EQUALITY_TIER_I18N_KEY,
  getScoreLabel,
  parseSsuSummary,
  getProtectionStatus,
} from '@/utils/equalityScore';
import { requiresIt } from '@/lib/rights/transSafety';
import type { TripPlace, TripDay } from '@/hooks/useTrips';
import { PerLegSafety } from './PerLegSafety';

interface Props {
  tripPlaces: TripPlace[];
  tripDays?: TripDay[];
  tripId?: string;
  canGenerate?: boolean;
  primaryCountryId?: string | null;
}

export function TripSafetyBriefing({
  tripPlaces,
  tripDays,
  tripId,
  primaryCountryId,
  canGenerate,
}: Props) {
  const { t } = useTranslation();

  const countryIds = useMemo(
    () => [
      ...new Set(
        [primaryCountryId, ...tripPlaces.map((p) => p.country_id)].filter(
          (id): id is string => !!id,
        ),
      ),
    ],
    [primaryCountryId, tripPlaces],
  );

  const placesPerCountry = useMemo(() => {
    const counts = new Map<string, number>();
    for (const place of tripPlaces) {
      if (place.country_id) {
        counts.set(place.country_id, (counts.get(place.country_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [tripPlaces]);

  const report = useTripSafety(countryIds);

  if (report.countries.length === 0) {
    return (
      <div className="text-center py-6 md:py-10 px-4 border-[1.5px] border-dashed border-border rounded-container">
        <Shield className="w-10 h-10 mx-auto mb-4 opacity-30" aria-hidden="true" />
        <h6 className="font-bold text-lg mb-0.5">{t('trips.safety.emptyTitle')}</h6>
        <p className="text-sm text-muted-foreground max-w-[420px] mx-auto">
          {t('trips.safety.emptyDescription')}
        </p>
      </div>
    );
  }

  return (
    <div>
      <RiskSnapshot report={report} />

      {(report.overallRisk === 'high' || report.overallRisk === 'critical') && (
        <div className="mb-4">
          <DiscreetModePrompt
            mode="toggle"
            reason={t('safety.discreetPrompt.tripReason', {
              defaultValue:
                'This trip includes a country where being queer can be prosecuted. With this on, lock-screen notifications and emails name no one and quote nothing.',
            })}
          />
        </div>
      )}

      {tripId && <AiSafetyNarrativeCard tripId={tripId} canGenerate={canGenerate} />}

      {report.crossBorderWarnings.length > 0 && (
        <div className="mb-4">
          <p className="font-bold mb-1 uppercase tracking-label text-xs2 text-muted-foreground">
            {t('trips.safety.crossBorderHeading')}
          </p>
          {report.crossBorderWarnings.map((w, i) => (
            <CrossBorderCard key={i} warning={w} />
          ))}
        </div>
      )}

      {tripId && tripDays && (
        <PerLegSafety tripId={tripId} tripPlaces={tripPlaces} tripDays={tripDays} />
      )}

      <p
        className={`font-bold mb-1.5 uppercase tracking-label text-xs2 text-muted-foreground ${tripId && tripDays ? 'mt-4' : ''}`}
      >
        {t('trips.safety.countriesHeading')}
      </p>

      <div className="flex flex-col gap-[0.3125rem]">
        {report.countries.map((country) => (
          <CountryAccordion
            key={country.id}
            country={country}
            placeCount={placesPerCountry.get(country.id) ?? 0}
          />
        ))}
      </div>

      <TripNewsSection countryIds={countryIds} />

      <div className="mt-4 p-2 rounded-element bg-muted flex items-start gap-[0.3125rem]">
        <Info className="w-4 h-4 mt-0.5 flex-shrink-0 opacity-70" aria-hidden="true" />
        <span className="text-xs text-muted-foreground">{t('trips.safety.dataSource')}</span>
      </div>
    </div>
  );
}

function RiskSnapshot({ report }: { report: TripSafetyReport }) {
  const { t } = useTranslation();
  const visual = useRiskVisual(report.overallRisk);
  const Icon = visual.Icon;

  // Ranked by verdict, not score: `equality_score ?? 100` sorted every
  // unmeasured country last, so it could never be named as the worst leg.
  const worstCountry = useMemo(() => worstCountryOf(report.countries), [report.countries]);

  return (
    <div className="p-2.5 md:p-4 mb-4" style={{ backgroundColor: visual.bg }}>
      <div className="flex items-start gap-2">
        <div
          className="flex-shrink-0 w-12 h-12 flex items-center justify-center"
          style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: visual.fg }}
        >
          <Icon className="w-6 h-6" />
        </div>
        <div className="flex-1 min-w-0">
          <p
            className="text-xs2 font-bold uppercase tracking-[0.06em] mb-[0.0625rem]"
            style={{ color: visual.fg }}
          >
            {t(`trips.safety.risk.${report.overallRisk}`)}
          </p>
          <h6 className="text-lg font-bold mb-0.5">
            {t(`trips.safety.headline.${report.overallRisk}`)}
          </h6>
          <p className="text-sm text-muted-foreground">
            {t('trips.safety.basedOn', { count: report.countries.length })}
          </p>

          {(report.hasDeathPenaltyDestination || report.hasCriminalizedDestination) && (
            <div className="mt-1.5 flex flex-col gap-[0.1875rem]">
              {report.hasDeathPenaltyDestination && (
                <div className="flex items-center gap-[0.1875rem]">
                  <Skull className="w-3.5 h-3.5 flex-shrink-0" style={{ color: visual.fg }} />
                  <span className="text-sm font-semibold" style={{ color: visual.fg }}>
                    {t('trips.safety.flags.deathPenalty')}
                  </span>
                </div>
              )}
              {report.hasCriminalizedDestination && !report.hasDeathPenaltyDestination && (
                <div className="flex items-center gap-[0.1875rem]">
                  <ShieldAlert className="w-3.5 h-3.5 flex-shrink-0" style={{ color: visual.fg }} />
                  <span className="text-sm font-semibold" style={{ color: visual.fg }}>
                    {t('trips.safety.flags.criminalized')}
                  </span>
                </div>
              )}
            </div>
          )}

          {worstCountry && report.overallRisk !== 'low' && (
            <span className="text-xs text-muted-foreground block mt-[0.3125rem]">
              {t('trips.safety.worstCountry', {
                country: worstCountry.name,
                score: worstCountry.equality_score != null ? worstCountry.equality_score : '—',
              })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function CrossBorderCard({
  warning,
}: {
  warning: TripSafetyReport['crossBorderWarnings'][number];
}) {
  const { t } = useTranslation();
  return (
    <div className="p-2 mb-1 flex items-start gap-[0.3125rem] bg-muted">
      <AlertTriangle className="w-[18px] h-[18px] flex-shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold mb-[0.0625rem]">
          {t('trips.safety.crossBorderTitle', {
            from: warning.from.name,
            to: warning.to.name,
          })}
        </p>
        <span className="text-xs text-muted-foreground">
          {t('trips.safety.crossBorderBody', { drop: warning.scoreDrop })}
        </span>
      </div>
    </div>
  );
}

function CountryAccordion({
  country,
  placeCount,
}: {
  country: ReturnType<typeof useTripSafety>['countries'][number];
  placeCount: number;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const scoreInfo = getScoreLabel(country.equality_score);
  const protectionStatus = getProtectionStatus(country.lgbti_employment_protection);
  const ssuSummary = parseSsuSummary(
    typeof country.lgbti_same_sex_unions === 'string'
      ? country.lgbti_same_sex_unions
      : country.lgbti_same_sex_unions != null
        ? JSON.stringify(country.lgbti_same_sex_unions)
        : null,
  );
  const warningCount = (country.criminalized ? 1 : 0) + (country.deathPenalty ? 1 : 0);

  /**
   * The one trans-specific fact this briefing carries, and it is a LEGAL one:
   * whether the destination will change a gender marker, and what it demands
   * first. Documents that do not match how you present are the border risk the
   * criminalisation-based tier above cannot see at all.
   *
   * TGEU's documented-violence counts are deliberately NOT surfaced here. This
   * is the locked traffic-light surface, and those counts rank countries close
   * to inversely to legal risk — sat beside a risk tier they would read as a
   * ranking of danger, which is the opposite of what they measure. They live on
   * /tags/rights-by-country/trans and the country page.
   */
  const genderRecognition = (() => {
    const lgr = country.lgbti_gender_recognition as Record<string, unknown> | null;
    if (!lgr || typeof lgr !== 'object') return null;
    const marker = String(lgr.gender_marker ?? '').trim();
    if (!marker || /^(no data|unknown|n\/a)$/i.test(marker)) return null;
    const costs: string[] = [];
    // ILGA writes "Required", not "Yes". The /^yes$/i test that stood here
    // until 2026-09-01 matched no country, so this annotation — the cost of a
    // document change, on the trip safety briefing — never rendered at all.
    if (requiresIt(lgr.requires_surgery))
      costs.push(t('trips.safety.detail.gr.surgery', 'surgery required'));
    if (requiresIt(lgr.requires_diagnosis))
      costs.push(t('trips.safety.detail.gr.diagnosis', 'diagnosis required'));
    return costs.length > 0 ? `${marker} — ${costs.join(', ')}` : marker;
  })();

  return (
    <Card>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          asChild
          aria-expanded={open}
          aria-label={t('trips.safety.toggleDetails', { country: country.name })}
        >
          <button
            type="button"
            className="flex items-center justify-between gap-1.5 w-full p-2 bg-transparent border-0 cursor-pointer text-left text-inherit transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline focus-visible:-outline-offset-2"
            style={{ outlineColor: 'hsl(var(--foreground))' }}
          >
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              {/* Score chip */}
              <div
                className="flex-shrink-0 w-12 h-12 rounded-element flex flex-col items-center justify-center"
                style={{ backgroundColor: scoreInfo.bgColor, color: scoreInfo.color }}
                aria-hidden="true"
              >
                <span className="text-base font-bold leading-none">
                  {country.equality_score ?? '—'}
                </span>
                <span className="text-3xs leading-none mt-[0.0625rem] opacity-85">/100</span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-[0.1875rem] flex-wrap">
                  <p className="font-bold text-base">{country.name}</p>
                  <Badge variant="secondary">
                    {t(`trips.safety.scoreLabel.${EQUALITY_TIER_I18N_KEY[scoreInfo.tier]}`, {
                      defaultValue: scoreInfo.label,
                    })}
                  </Badge>
                  {warningCount > 0 && (
                    <Badge variant="destructive">
                      {t('trips.safety.warningCount', { count: warningCount })}
                    </Badge>
                  )}
                </div>
                {placeCount > 0 && (
                  <div className="inline-flex items-center gap-0.5 mt-[0.0625rem] text-muted-foreground">
                    <MapPin className="w-3 h-3" aria-hidden="true" />
                    <span className="text-xs">
                      {t('trips.safety.stops', { count: placeCount })}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <ChevronDown
              className="w-[18px] h-[18px] flex-shrink-0 opacity-50 transition-transform duration-fast"
              style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
              aria-hidden="true"
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <CardContent>
            <div className="border-t border-border pt-2 flex flex-col gap-[0.3125rem]">
              {country.criminalized && (
                <DetailRow
                  icon={ShieldAlert}
                  tone="destructive"
                  label={t('trips.safety.detail.criminalized.label')}
                  value={t('trips.safety.detail.criminalized.value')}
                />
              )}
              {country.deathPenalty && (
                <DetailRow
                  icon={Skull}
                  tone="destructive"
                  label={t('trips.safety.detail.deathPenalty.label')}
                  value={t('trips.safety.detail.deathPenalty.value')}
                />
              )}

              <DetailRow label={t('trips.safety.detail.ssu')} value={ssuSummary} />
              <DetailRow label={t('trips.safety.detail.employment')} value={protectionStatus.so} />
              {genderRecognition && (
                <DetailRow
                  label={t('trips.safety.detail.genderRecognition', 'Gender marker change')}
                  value={genderRecognition}
                />
              )}

              <div className="mt-0.5 p-1.5 rounded-badge bg-muted flex items-start gap-1">
                <Info className="w-3.5 h-3.5 mt-0.5 opacity-60 flex-shrink-0" aria-hidden="true" />
                <span className="text-xs text-muted-foreground">
                  {t(`trips.safety.tip.${tipBucket(country.equality_score)}`)}
                </span>
              </div>

              {country.code && (
                <a
                  href={`https://database.ilga.org/${country.code.toLowerCase()}-lgbti`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 mt-0.5 self-start text-13 font-semibold no-underline hover:underline text-foreground"
                >
                  {t('trips.safety.viewOnIlga')}
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function DetailRow({
  icon: Icon,
  tone,
  label,
  value,
}: {
  icon?: typeof Shield;
  tone?: 'destructive';
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-1">
      {Icon && (
        <Icon
          className="w-3.5 h-3.5 mt-0.5 flex-shrink-0"
          color={tone === 'destructive' ? '#dc2626' : undefined}
          aria-hidden="true"
        />
      )}
      <div className="flex-1 min-w-0">
        <span className="block uppercase tracking-label font-bold text-muted-foreground text-2xs">
          {label}
        </span>
        <p
          className={
            tone === 'destructive'
              ? 'text-destructive font-semibold text-sm'
              : 'text-foreground text-sm'
          }
        >
          {value}
        </p>
      </div>
    </div>
  );
}

function tipBucket(score: number | null): 'safe' | 'caution' | 'danger' {
  if (score == null) return 'caution';
  if (score >= 60) return 'safe';
  if (score >= 30) return 'caution';
  return 'danger';
}
