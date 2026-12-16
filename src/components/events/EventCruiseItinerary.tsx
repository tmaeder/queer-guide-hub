import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { ShieldAlert } from '@/components/icons';
import { CruisePortSafety } from '@/components/events/CruisePortSafety';
import { EntityMap, type EntityMapMarker } from '@/components/map/EntityMap';
import {
  formatPortTime,
  localizedPortNote,
  isStatusStale,
  portRiskKind,
  routeCoordinates,
  type CruisePort,
  type CruiseSailing,
} from '@/lib/cruise';

/**
 * Cruise block on the event page: sailing facts, port warnings, and the
 * day-by-day itinerary. Sea days are explicit rows; a cancelled call stays
 * listed (struck through AND labelled — colour and strike are never the only
 * cue) so a rerouted sailing shows what changed.
 */
export function EventCruiseItinerary({
  sailing,
  now = new Date(),
  bookingOpen = true,
}: {
  sailing: CruiseSailing;
  now?: Date;
  /**
   * False for a sailing that has ended or was cancelled: its booking status
   * describes nothing a reader can act on, so the fact is left out rather
   * than showing "On sale" for a voyage that sailed years ago.
   */
  bookingOpen?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const dateFmt = new Intl.DateTimeFormat(i18n.language || 'en', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  const checkedFmt = new Intl.DateTimeFormat(i18n.language || 'en', { dateStyle: 'medium' });

  const facts: Array<[string, ReactNode]> = [];
  if (sailing.ship_name) facts.push([t('events.cruise.fact.ship', 'Ship'), sailing.ship_name]);
  if (sailing.cruise_line)
    facts.push([t('events.cruise.fact.cruiseLine', 'Cruise line'), sailing.cruise_line]);
  if (sailing.organization)
    facts.push([
      t('events.cruise.fact.operator', 'Organised by'),
      sailing.organization.slug ? (
        <LocalizedLink to={`/organizations/${sailing.organization.slug}`}>
          {sailing.organization.name}
        </LocalizedLink>
      ) : (
        sailing.organization.name
      ),
    ]);
  if (sailing.nights)
    facts.push([t('events.cruise.fact.nights', 'Nights'), String(sailing.nights)]);
  facts.push([
    t('events.cruise.fact.type', 'Type'),
    t(`events.cruise.sailingType.${sailing.sailing_type}`),
  ]);
  facts.push([t('events.cruise.fact.crowd', 'Crowd'), t(`events.cruise.crowd.${sailing.crowd}`)]);
  if (sailing.return_city)
    facts.push([t('events.cruise.fact.disembark', 'Ends in'), sailing.return_city.name]);

  const stale = isStatusStale(sailing.status_checked_at, now);
  const statusLabel = t(`events.cruise.status.${sailing.booking_status}`);
  if (bookingOpen)
    facts.push([
      t('events.cruise.fact.booking', 'Booking'),
      sailing.status_checked_at ? (
        <>
          {statusLabel}{' '}
          <span className="text-muted-foreground">
            {stale
              ? t('events.cruise.statusStale', '(last checked {{date}}, ask the operator)', {
                  date: checkedFmt.format(new Date(sailing.status_checked_at)),
                })
              : t('events.cruise.statusAsOf', '(as of {{date}})', {
                  date: checkedFmt.format(new Date(sailing.status_checked_at)),
                })}
          </span>
        </>
      ) : (
        statusLabel
      ),
    ]);

  // One pin per port, in calling order; a port visited twice (round trip)
  // gets one pin. Cancelled calls and sea days have no pin.
  const routeLine = routeCoordinates(sailing.ports);
  const seen = new Set<string>();
  const routeMarkers: EntityMapMarker[] = [];
  for (const p of sailing.ports) {
    if (p.is_sea_day || p.status === 'cancelled' || !p.city) continue;
    if (p.city.latitude == null || p.city.longitude == null || seen.has(p.city.id)) continue;
    seen.add(p.city.id);
    routeMarkers.push({
      id: p.city.id,
      lat: Number(p.city.latitude),
      lng: Number(p.city.longitude),
      name: p.city.name,
      subtitle: p.country?.name,
      type: 'cities',
      linkTo: p.city.slug ? `/city/${p.city.slug}` : undefined,
    });
  }

  const portLine = (p: CruisePort) => {
    if (p.is_sea_day) return t('events.cruise.seaDay', 'At sea');
    if (!p.city) return null;
    const name = p.city.slug ? (
      <LocalizedLink to={`/city/${p.city.slug}`}>{p.city.name}</LocalizedLink>
    ) : (
      p.city.name
    );
    return (
      <>
        {name}
        {p.country && <span className="text-muted-foreground">, {p.country.name}</span>}
      </>
    );
  };

  const times = (p: CruisePort) => {
    const a = formatPortTime(p.arrive_time);
    const d = formatPortTime(p.depart_time);
    if (a && d) return `${a}–${d}`;
    if (d) return t('events.cruise.departs', 'Departs {{time}}', { time: d });
    if (a) return t('events.cruise.arrives', 'Arrives {{time}}', { time: a });
    return null;
  };

  return (
    <div className="flex flex-col gap-6" data-testid="cruise-itinerary">
      <dl className="grid grid-cols-1 gap-x-8 gap-y-6 rounded-container bg-card p-6 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex flex-col">
            <dt className="text-13 text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-15 font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <CruisePortSafety ports={sailing.ports} />

      {routeLine.length > 1 && (
        <EntityMap
          center={routeLine[0]}
          zoom={4}
          height={280}
          markers={routeMarkers}
          line={routeLine}
          className="w-full"
        />
      )}

      {sailing.ports.length > 0 && (
        <ol
          className="flex flex-col divide-y divide-border"
          aria-label={t('events.cruise.itinerary', 'Itinerary')}
        >
          {sailing.ports.map((p) => {
            const cancelled = p.status === 'cancelled';
            const risky = !p.is_sea_day && !cancelled && portRiskKind(p.risk) !== null;
            const timeText = times(p);
            return (
              <li key={p.seq} className="flex items-baseline gap-4 py-2">
                <span className="w-24 flex-shrink-0 text-13 text-muted-foreground">
                  {t('events.cruise.day', 'Day {{n}}', { n: p.day_number })}
                  {p.port_date && (
                    <span className="block">
                      {dateFmt.format(new Date(`${p.port_date}T00:00:00Z`))}
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cancelled ? 'line-through' : undefined}>{portLine(p)}</span>
                  {cancelled && (
                    <span className="ml-2 whitespace-nowrap text-13 font-semibold">
                      {t('events.cruise.portCancelled', 'Cancelled')}
                    </span>
                  )}
                  {p.status === 'substituted' && (
                    <span className="ml-2 whitespace-nowrap text-13 font-semibold">
                      {t('events.cruise.portSubstituted', 'Replacement port')}
                    </span>
                  )}
                  {risky && (
                    <span className="ml-2 inline-flex items-center gap-1 text-13 font-semibold">
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
                      {t('events.cruise.portRisk', 'Legal risk')}
                    </span>
                  )}
                  {p.is_overnight && (
                    <span className="ml-2 text-13 text-muted-foreground">
                      {t('events.cruise.overnight', 'Overnight')}
                    </span>
                  )}
                  {p.note && (
                    <span className="block text-13 text-muted-foreground">
                      {localizedPortNote(p, i18n.language)}
                    </span>
                  )}
                </span>
                {timeText && !cancelled && (
                  <span className="flex-shrink-0 text-13 tabular-nums text-muted-foreground">
                    {timeText}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
