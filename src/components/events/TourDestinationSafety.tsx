import { tourDestinationLabel } from '@/lib/tours';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { portRiskKind, type CruisePortRisk } from '@/lib/cruise';
import { LocalizedLink } from '@/components/routing/LocalizedLink';

interface DestinationRisk {
  country: { id: string; name: string; slug: string | null; code: string };
  risk: CruisePortRisk | null;
}

export function TourDestinationSafety({ codes }: { codes: string[] }) {
  const { t, i18n } = useTranslation();
  const query = useQuery({
    queryKey: ['tour-destination-risks', codes],
    enabled: codes.length > 0,
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await untypedRpc<DestinationRisk[]>('tour_destination_risks', {
        p_codes: codes,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  const warnings = (query.data ?? []).filter((item) => portRiskKind(item.risk));
  if (!warnings.length && !query.isError) return null;
  return (
    <aside className="space-y-2 rounded-element border border-border p-4">
      <h3 className="text-15 font-bold">{t('events.tour.safety')}</h3>
      {query.isError ? (
        <p className="text-sm">{t('events.tour.safetyUnavailable')}</p>
      ) : (
        <ul className="space-y-2">
          {warnings.map(({ country, risk }) => {
            const kind = portRiskKind(risk);
            const key =
              kind === 'death_confirmed'
                ? 'deathConfirmed'
                : kind === 'death_possible'
                  ? 'deathPossible'
                  : 'criminalized';
            return (
              <li key={country.id} className="text-sm">
                <span className="font-semibold">
                  {t(`events.cruise.safety.${key}`, {
                    country: tourDestinationLabel(country.name, i18n.language || 'en', t),
                  })}
                </span>{' '}
                {country.slug && (
                  <LocalizedLink to={`/country/${country.slug}`}>
                    {t('events.cruise.safety.countryLink', {
                      country: tourDestinationLabel(country.name, i18n.language || 'en', t),
                    })}
                  </LocalizedLink>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
