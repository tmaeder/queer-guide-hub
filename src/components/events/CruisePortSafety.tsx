import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useRiskVisual } from '@/hooks/useRiskVisual';
import { portCountryWarnings, type CruisePort, type PortRiskKind } from '@/lib/cruise';

/**
 * Legal risk at the ports a sailing calls at. Product decision: ports WARN,
 * they never gate — events.safety_gated stays driven by the departure port.
 * The risk comes from cruise_country_risk(), which calls the same
 * location_is_high_risk() the safety layer gates on.
 *
 * Renders nothing when no port is in a criminalizing country. Uses the locked
 * trip-safety palette via useRiskVisual, like TripSafetyBriefing.
 */
export function CruisePortSafety({ ports }: { ports: CruisePort[] }) {
  const { t } = useTranslation();
  const warnings = portCountryWarnings(ports);
  const worst = warnings[0]?.kind;
  const visual = useRiskVisual(worst && worst !== 'criminalized' ? 'critical' : 'high');
  if (warnings.length === 0) return null;
  const Icon = visual.Icon;

  const line = (kind: PortRiskKind, country: string) => {
    switch (kind) {
      case 'death_confirmed':
        return t(
          'events.cruise.safety.deathConfirmed',
          'Same-sex relations can carry the death penalty in {{country}}.',
          { country },
        );
      case 'death_possible':
        return t(
          'events.cruise.safety.deathPossible',
          'In {{country}} the death penalty for same-sex relations cannot be ruled out.',
          { country },
        );
      default:
        return t(
          'events.cruise.safety.criminalized',
          'Same-sex relations are criminalized in {{country}}.',
          {
            country,
          },
        );
    }
  };

  return (
    <section
      aria-labelledby="cruise-port-safety-heading"
      className="rounded-element border p-4"
      style={{ backgroundColor: visual.bg, borderColor: visual.border }}
      data-testid="cruise-port-safety"
    >
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-5 w-5 flex-shrink-0" style={{ color: visual.fg }} aria-hidden />
        <div className="min-w-0 flex-1">
          <h3
            id="cruise-port-safety-heading"
            className="text-15 font-bold"
            style={{ color: visual.fg }}
          >
            {t('events.cruise.safety.heading', 'Ports with legal risk for queer people')}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('events.cruise.safety.intro', 'Read the country page before going ashore.')}
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {warnings.map((w) => (
              <li key={w.country.id} className="text-sm">
                <span className="font-semibold">{line(w.kind, w.country.name)}</span>
                {w.ports.length > 0 && (
                  <span className="text-muted-foreground">
                    {' '}
                    {t('events.cruise.safety.ports', 'Ports: {{ports}}.', {
                      ports: w.ports.join(', '),
                    })}
                  </span>
                )}{' '}
                {w.country.slug && (
                  <LocalizedLink to={`/country/${w.country.slug}`} className="underline">
                    {t('events.cruise.safety.countryLink', 'Laws in {{country}}', {
                      country: w.country.name,
                    })}
                  </LocalizedLink>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
