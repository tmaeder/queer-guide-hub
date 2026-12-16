import { useTranslation } from 'react-i18next';
import { ExternalLink } from '@/components/icons';
import {
  CityCountryAutocomplete,
  type GeoSelection,
} from '@/components/trips/create/CityCountryAutocomplete';
import { CruisePortSafety } from '@/components/events/CruisePortSafety';
import {
  useCruisePortCities,
  useCruiseSubmissionCandidates,
  type CruiseSubmissionRow,
} from '@/hooks/useCruiseSubmission';
import { useCruiseAdmin } from '@/hooks/useCruiseAdmin';
import {
  applyCruiseReviewChoice,
  changeRequestTarget,
  type CruiseReviewChoice,
  type CruiseSubmissionData,
} from '@/lib/cruiseSubmission';
import type { CruisePort } from '@/lib/cruise';

const REASON_LABEL: Record<string, string> = {
  cruise_type: 'already a cruise',
  ship: 'same ship',
  title_word: 'title word',
  port_city: 'port city',
};

function day(value: string | null | undefined) {
  return value ? value.slice(0, 10) : '—';
}

/**
 * Take-over panel for a cruise submission in the review workspace: shows what
 * was submitted, lets the reviewer attach it to an existing event or create a
 * new one, resolve ports the submitter could not find, and previews the port
 * legality warnings readers will see. The decision itself is the workspace's
 * approve button, which calls accept_cruise_submission.
 */
export function CruiseSubmissionPanel({
  submissionId,
  row,
  loading,
  error,
  choice,
  onChange,
}: {
  submissionId: string;
  row: CruiseSubmissionRow | null | undefined;
  loading: boolean;
  error: Error | null;
  choice: CruiseReviewChoice;
  onChange: (choice: CruiseReviewChoice) => void;
}) {
  const { t } = useTranslation();
  const candidates = useCruiseSubmissionCandidates(submissionId);

  const data: CruiseSubmissionData | null =
    row?.data && typeof row.data === 'object' && 'cruise' in row.data
      ? applyCruiseReviewChoice(row.data, choice)
      : null;
  const cityIds = (data?.cruise.ports ?? []).map((p) => p.city_id).filter((x): x is string => !!x);
  const portCities = useCruisePortCities(cityIds);
  const target = changeRequestTarget(data);
  const current = useCruiseAdmin(target ?? '');

  if (loading) return <p className="mb-4 text-sm text-muted-foreground">Loading submission…</p>;
  if (error)
    return <p className="mb-4 text-sm text-destructive">Could not load: {error.message}</p>;
  if (!row || !data)
    return (
      <p className="mb-4 text-sm text-destructive">
        This cruise submission has no readable cruise data. Reject it or ask the submitter again.
      </p>
    );

  const taken = row.status === 'approved' && row.promoted_to_id;
  const s = data.cruise.sailing;
  const org = data.cruise.organizer;
  const byCity = new Map((portCities.data ?? []).map((c) => [c.city_id, c]));

  const previewPorts: CruisePort[] = data.cruise.ports.map((p, i) => {
    const c = p.city_id ? byCity.get(p.city_id) : undefined;
    return {
      seq: i + 1,
      day_number: p.day_number,
      port_date: p.port_date,
      is_sea_day: p.is_sea_day,
      arrive_time: p.arrive_time,
      depart_time: p.depart_time,
      is_overnight: p.is_overnight,
      status: p.status as CruisePort['status'],
      note: p.note,
      city: c
        ? {
            id: c.city_id,
            name: c.city_name,
            slug: c.city_slug,
            latitude: c.latitude,
            longitude: c.longitude,
          }
        : null,
      country:
        c && c.country_id
          ? {
              id: c.country_id,
              name: c.country_name ?? '',
              code: c.country_code,
              slug: c.country_slug,
            }
          : null,
      risk: c?.risk ?? null,
    };
  });

  const facts: Array<[string, string]> = [
    [
      'Dates',
      `${day(data.start_date)} – ${day(data.end_date)}${s.nights ? ` · ${s.nights} nights` : ''}`,
    ],
    [
      'Operator',
      org.organization_id
        ? `${org.name ?? org.organization_id} (existing)`
        : `${org.name ?? '—'} (new)`,
    ],
    ...(org.website ? ([['Operator website', org.website]] as Array<[string, string]>) : []),
    ['Ship', [s.ship_name, s.cruise_line].filter(Boolean).join(' · ') || '—'],
    ['Sailing type', s.sailing_type ? t(`events.cruise.sailingType.${s.sailing_type}`) : '—'],
    ['Crowd', s.crowd ? t(`events.cruise.crowd.${s.crowd}`) : '—'],
    ['Region', s.region ? t(`events.cruise.region.${s.region}`) : '—'],
    ['Booking', s.booking_status ? t(`events.cruise.status.${s.booking_status}`) : '—'],
    [
      'Price from',
      data.price_min != null ? `${data.price_min} ${data.currency ?? ''}`.trim() : '—',
    ],
    ['Includes', s.price_includes.length ? s.price_includes.join(', ') : '—'],
    [
      'Submitter',
      `${data.cruise.contact.works_for_operator ? 'works for the operator' : 'not the operator'}${
        data.cruise.contact.email ? ` · ${data.cruise.contact.email}` : ''
      }`,
    ],
  ];

  return (
    <div className="mb-6 flex flex-col gap-6" data-testid="cruise-submission-panel">
      {taken && (
        <p className="rounded-element bg-muted p-4 text-sm">
          Already taken over as event{' '}
          <a href={`/admin/content/events?edit=${row.promoted_to_id}`} className="underline">
            {row.promoted_to_id}
          </a>
          .
        </p>
      )}

      {target && (
        <section
          aria-labelledby="cruise-sub-change"
          className="rounded-element bg-muted p-4 text-sm"
          data-testid="cruise-change-request"
        >
          <h3 id="cruise-sub-change" className="mb-1 text-15 font-bold">
            Change request from the verified operator
          </h3>
          <p className="mb-2">
            The operator asks to replace this cruise&apos;s title, dates, ship or route. Taking over
            overwrites title and dates of the target event and replaces its itinerary.
          </p>
          {current.data?.exists ? (
            <p className="text-13">
              Published now: {current.data.sailing.ship_name || 'no ship'} ·{' '}
              {current.data.ports
                .map((p) => (p.is_sea_day ? 'at sea' : (p.city_name ?? '?')))
                .join(' → ')}
            </p>
          ) : (
            current.isLoading && <p className="text-13">Loading the published version…</p>
          )}
        </section>
      )}

      <section aria-labelledby="cruise-sub-facts">
        <h3 id="cruise-sub-facts" className="mb-2 text-15 font-bold">
          Submitted sailing
        </h3>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="m-0 break-words">{v}</dd>
            </div>
          ))}
          <dt className="text-muted-foreground">Booking link</dt>
          <dd className="m-0 break-all">
            <a
              href={data.ticket_url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {data.ticket_url}
            </a>
          </dd>
        </dl>
        {data.description && <p className="mt-2 whitespace-pre-line text-sm">{data.description}</p>}
      </section>

      <section aria-labelledby="cruise-sub-target">
        <h3 id="cruise-sub-target" className="mb-1 text-15 font-bold">
          Target event
        </h3>
        <p className="mb-2 text-13 text-muted-foreground">
          Attach to an event that already describes this sailing, or create a new one. Attaching
          keeps the event&apos;s existing fields and only fills what is empty.
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Target event</legend>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name={`cruise-target-${submissionId}`}
              checked={choice.eventId === null}
              onChange={() => onChange({ ...choice, eventId: null, touched: true })}
              className="mt-1"
            />
            <span>Create a new event</span>
          </label>
          {candidates.isLoading && (
            <p className="text-13 text-muted-foreground">Looking for existing events…</p>
          )}
          {candidates.error && (
            <p className="text-13 text-destructive">
              Could not search existing events: {candidates.error.message}
            </p>
          )}
          {target && !(candidates.data ?? []).some((c) => c.id === target) && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={`cruise-target-${submissionId}`}
                checked={choice.eventId === target}
                onChange={() => onChange({ ...choice, eventId: target, touched: true })}
                className="mt-1"
              />
              <span>The operator&apos;s cruise this change request is for</span>
            </label>
          )}
          {(candidates.data ?? []).map((c) => (
            <label key={c.id} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={`cruise-target-${submissionId}`}
                checked={choice.eventId === c.id}
                onChange={() => onChange({ ...choice, eventId: c.id, touched: true })}
                className="mt-1"
              />
              <span className="min-w-0">
                <span className="font-semibold">{c.title}</span>{' '}
                <span className="text-muted-foreground">
                  · {day(c.start_date)}
                  {c.city ? ` · ${c.city}` : ''} · {c.event_type ?? 'no type'}
                  {c.has_sailing
                    ? ` · has cruise data${c.ship_name ? ` (${c.ship_name})` : ''}`
                    : ''}
                </span>
                {c.reasons.length > 0 && (
                  <span className="block text-13 text-muted-foreground">
                    Match: {c.reasons.map((r) => REASON_LABEL[r] ?? r).join(', ')}
                  </span>
                )}
                {c.slug && (
                  <a
                    href={`/events/${c.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-13 underline"
                  >
                    Open event <ExternalLink size={12} aria-hidden />
                  </a>
                )}
              </span>
            </label>
          ))}
          {candidates.data && candidates.data.length === 0 && (
            <p className="text-13 text-muted-foreground">No existing event in this date window.</p>
          )}
        </fieldset>
        {choice.eventId && candidates.data?.find((c) => c.id === choice.eventId)?.has_sailing && (
          <p className="mt-2 text-13 font-semibold">
            This event already has cruise data. Taking over replaces its ship, operator and
            itinerary with the submitted ones.
          </p>
        )}
      </section>

      <section aria-labelledby="cruise-sub-route">
        <h3 id="cruise-sub-route" className="mb-2 text-15 font-bold">
          Itinerary
        </h3>
        <ol className="flex flex-col gap-2">
          {(row.data as CruiseSubmissionData).cruise.ports.map((p, i) => {
            const picked = choice.resolved[i];
            const unresolved = !p.is_sea_day && !p.city_id;
            return (
              <li key={i} className="rounded-element border border-border-hairline p-2 text-sm">
                <div className="flex flex-wrap gap-x-4">
                  <span className="font-semibold">Day {p.day_number}</span>
                  {p.port_date && <span>{p.port_date}</span>}
                  {p.is_sea_day ? (
                    <span>At sea</span>
                  ) : (
                    <span>
                      {picked
                        ? `${picked.city_name}, ${picked.country_name}`
                        : [p.city_name, p.country_name].filter(Boolean).join(', ')}
                    </span>
                  )}
                  {(p.arrive_time || p.depart_time) && (
                    <span className="text-muted-foreground">
                      {p.arrive_time ?? '—'} – {p.depart_time ?? '—'}
                    </span>
                  )}
                  {p.is_overnight && <span>overnight</span>}
                  {p.status !== 'scheduled' && <span className="font-semibold">{p.status}</span>}
                </div>
                {p.note && <p className="mt-1 text-13 text-muted-foreground">{p.note}</p>}
                {unresolved && (
                  <div className="mt-2">
                    <p className="mb-1 text-13 font-semibold">
                      Port not in the city list. Pick the city:
                    </p>
                    <CityCountryAutocomplete
                      id={`cruise-resolve-${submissionId}-${i}`}
                      label="Port city"
                      value={
                        picked
                          ? ({
                              cityId: picked.city_id,
                              cityName: picked.city_name,
                              countryId: '',
                              countryName: picked.country_name,
                              countryCode: null,
                              timezone: null,
                            } satisfies GeoSelection)
                          : null
                      }
                      onChange={(g) => {
                        const resolved = { ...choice.resolved };
                        if (g)
                          resolved[i] = {
                            city_id: g.cityId,
                            city_name: g.cityName,
                            country_name: g.countryName,
                          };
                        else delete resolved[i];
                        onChange({ ...choice, resolved });
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="cruise-sub-safety">
        <h3 id="cruise-sub-safety" className="mb-2 text-15 font-bold">
          Port legality readers will see
        </h3>
        {portCities.isLoading ? (
          <p className="text-13 text-muted-foreground">Checking ports…</p>
        ) : previewPorts.some((p) => p.risk && (p.risk.criminalized || p.risk.high_risk)) ? (
          <CruisePortSafety ports={previewPorts} />
        ) : (
          <p className="text-13 text-muted-foreground">No port in a criminalizing country.</p>
        )}
      </section>
    </div>
  );
}
