import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { byDay, isDateOnlyProgrammeChild, type ProgrammeChild } from '@/utils/prideProgramme';
import { byType, isParade, shouldOfferTypeToggle } from '@/utils/eventProgrammeView';
import { useEventTypeOptions } from '@/lib/eventTypes';
import { isProgrammeRole, PROGRAMME_ROLE_LABELS } from '@/lib/programmeRoles';
import { buildProgrammeIcs, downloadIcs } from '@/utils/prideIcs';
import { Button } from '@/components/ui/button';
import { getTimezoneAbbr, isValidTimezone } from '@/utils/timezone';

export interface ProgrammeCalendar {
  umbrella: {
    id: string;
    slug: string;
    title: string;
    start_date: string;
    end_date: string | null;
  };
  /** The WHOLE programme — on a child page `entries` excludes the page's own event. */
  children: ProgrammeChild[];
  location?: string;
}

/**
 * The programme of a multi-day event, as a timetable.
 *
 * WHY THIS IS NO LONGER THREE PRIDE LANES. The lanes (parade / festival / "Pride
 * Week") keyed on `pride_subtypes`, which is NULL on every child in the corpus, so
 * every child fell through to the `week` lane — and this component renders for ANY
 * umbrella, so a Madrid New Year's Eve party was published under a heading reading
 * "Pride Week". Measured 8 of 8. Renaming the lane would not have fixed it; the
 * vocabulary belongs to Pride and the page does not.
 *
 * Day is the primary axis: a festival's children are a timetable before they are a
 * taxonomy. A parade is pinned above it, because "which day must I be there" is the
 * one question a parade line exists to answer — that is the single genuinely
 * Pride-shaped thing worth keeping.
 *
 * COLOUR: one accent for the whole section. Groups are told apart by a `TransitIcon`
 * glyph plus a text label, NOT by colour — colour may never be the only cue
 * (WCAG 1.4.1). The pink station dot marks a heading and takes the ink ring every
 * track-coloured mark takes.
 *
 * LINKS: each row's link is an absolutely-positioned sibling of the row content,
 * never an anchor wrapping it — a row carries its own ticket link, and nesting one
 * interactive element in another is invalid HTML (axe `nested-interactive`).
 */

function fmtDay(iso: string, zone?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (!zone) return format(d, 'EEE, d MMM');
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(d)
    .replace(/^(\w+) /, '$1, ');
}

function fmtTime(iso: string, zone?: string | null, explicitTime = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hm = zone
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(d)
    : format(d, 'HH:mm');
  // For old payloads without precision keep the historical midnight fallback.
  // The RPC distinguishes legacy day bounds from timed events; preserve real midnight.
  if (hm === '00:00' && !explicitTime) return '';
  return hm;
}

function fmtSpan(children: readonly ProgrammeChild[], zone?: string | null): string {
  const localDay = zone ? new Intl.DateTimeFormat('en-CA', { timeZone: zone }) : null;
  const days = children
    .flatMap((child) => {
      const start = new Date(child.start_date);
      if (Number.isNaN(start.getTime())) return [];
      const end = new Date(child.end_date ?? child.start_date);
      return [start, end < start || Number.isNaN(end.getTime()) ? start : end].map((date) =>
        isDateOnlyProgrammeChild(child)
          ? date.toISOString().slice(0, 10)
          : (localDay?.format(date) ?? format(date, 'yyyy-MM-dd')),
      );
    })
    .sort();
  if (!days.length) return '';
  const label = (day: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${day}T00:00:00Z`));
  const first = days[0],
    last = days[days.length - 1];
  return first === last ? label(first) : `${label(first)} – ${label(last)}`;
}

/** Human label for an `event_type` slug, from the vocabulary the admin form uses. */

function ProgrammeRow({ child, zone }: { child: ProgrammeChild; zone?: string | null }) {
  const { t } = useTranslation();
  const dateOnly = isDateOnlyProgrammeChild(child);
  const time = dateOnly ? '' : fmtTime(child.start_date, zone, child.date_precision === 'datetime');
  const place = child.venue_name || child.address || '';

  return (
    <li className="relative">
      <div className="flex items-baseline gap-4 border-b border-border-hairline py-2">
        <span className="w-14 shrink-0 text-13 tabular-nums text-muted-foreground">
          {time || fmtDay(child.start_date, dateOnly ? 'UTC' : zone).split(',')[0]}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{child.title}</span>
          {place && <span className="block text-13 text-muted-foreground">{place}</span>}
        </span>
        {child.programme_official === false ? (
          // Attached for readers, not run by the festival. Text, not colour, carries it.
          <Badge variant="mark" className="shrink-0">
            {t('events.programme.satellite', 'Satellite')}
          </Badge>
        ) : null}
        {child.is_free ? (
          <Badge variant="soft" className="shrink-0">
            {t('events.programme.free', 'Free')}
          </Badge>
        ) : null}
      </div>
      <LocalizedLink
        to={`/events/${child.slug}`}
        aria-label={child.title}
        className="absolute inset-0 rounded-element no-underline"
      />
    </li>
  );
}

function Group({
  id,
  title,
  span,
  entries,
  isToday = false,
  zone,
}: {
  id: string;
  title: string;
  span?: string;
  entries: ProgrammeChild[];
  isToday?: boolean;
  zone?: string | null;
}) {
  const { t } = useTranslation();
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby={`programme-${id}`} className="mb-8 last:mb-0">
      <div className="mb-4 flex items-center gap-4">
        <span
          aria-hidden
          className="size-3 shrink-0 rounded-full border border-track-ring bg-track-pink"
        />
        <h3 id={`programme-${id}`} className="text-title font-bold">
          {title}
        </h3>
        {span && <span className="text-13 text-muted-foreground">{span}</span>}
        {isToday && <Badge variant="mark-solid">{t('events.programme.today', 'Today')}</Badge>}
      </div>
      <ul className="list-none p-0">
        {entries.map((c) => (
          <ProgrammeRow key={c.id} child={c} zone={zone} />
        ))}
      </ul>
    </section>
  );
}

export function EventProgramme({
  entries,
  calendar,
  timeZone,
}: {
  entries: ProgrammeChild[];
  /** When set, offers the whole programme as one .ics download. */
  calendar?: ProgrammeCalendar;
  /** The event's IANA zone. Times and days are shown in it and labelled. */
  timeZone?: string | null;
}) {
  const zone = timeZone && isValidTimezone(timeZone) ? timeZone : null;
  const eventTypeOptions = useEventTypeOptions();
  const typeLabel = (slug: string) =>
    isProgrammeRole(slug)
      ? PROGRAMME_ROLE_LABELS[slug]
      : (eventTypeOptions.find((option) => option.value === slug)?.label ?? slug);
  const todayKey = zone
    ? new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date())
    : format(new Date(), 'yyyy-MM-dd');
  const { t } = useTranslation();
  const [axis, setAxis] = useState<'day' | 'type'>('day');

  const parades = useMemo(() => entries.filter(isParade), [entries]);
  // A pinned parade is not repeated in the timetable below; it is the same event and
  // showing it twice reads as two.
  const rest = useMemo(() => entries.filter((c) => !isParade(c)), [entries]);

  const days = useMemo(() => byDay(rest, zone), [rest, zone]);
  const types = useMemo(() => byType(rest), [rest]);
  const offerToggle = useMemo(() => shouldOfferTypeToggle(rest), [rest]);
  const view = offerToggle ? axis : 'day';

  if (entries.length === 0) return null;

  // One stated convention for every time below: the event's local time when
  // its zone is known, otherwise the reader's own.
  const zoneAbbr = getTimezoneAbbr(
    zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    entries[0].start_date,
  );
  const tzNote = zone
    ? t('events.programme.localTime', 'Times are local to the event ({{zone}}).', {
        zone: zoneAbbr ?? zone,
      })
    : zoneAbbr
      ? t('events.programme.yourTime', 'Times are in your time zone ({{zone}}).', {
          zone: zoneAbbr,
        })
      : t('events.programme.yourTimeBare', 'Times are in your time zone.');

  return (
    <div>
      <p className="mb-4 text-13 text-muted-foreground">{tzNote}</p>
      {parades.length > 0 && (
        <section aria-labelledby="programme-parade" className="mb-8">
          <div className="mb-4 flex items-center gap-4">
            <TransitIcon name="march" size={24} className="shrink-0 text-foreground" />
            <h3 id="programme-parade" className="text-title font-bold">
              {t('events.programme.parade', 'Parade')}
            </h3>
            <span className="text-13 text-muted-foreground">{fmtSpan(parades, zone)}</span>
          </div>
          <ul className="list-none p-0">
            {parades.map((c) => (
              <ProgrammeRow key={c.id} child={c} zone={zone} />
            ))}
          </ul>
        </section>
      )}

      {offerToggle && (
        <div className="mb-6 flex items-center gap-2">
          <TransitIcon name="hours" size={20} className="shrink-0 text-muted-foreground" />
          {(['day', 'type'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setAxis(option)}
              aria-pressed={axis === option}
              className={
                axis === option
                  ? 'rounded-badge bg-track-pink px-2 py-0.5 text-2xs font-bold uppercase tracking-wider text-foreground'
                  : 'rounded-badge px-2 py-0.5 text-2xs uppercase tracking-wider text-muted-foreground'
              }
            >
              {option === 'day'
                ? t('events.programme.byDay', 'By day')
                : t('events.programme.byType', 'By type')}
            </button>
          ))}
        </div>
      )}

      {view === 'day'
        ? days.map(([day, group]) => (
            <Group
              key={day}
              id={day}
              title={fmtDay(group[0].start_date, isDateOnlyProgrammeChild(group[0]) ? 'UTC' : zone)}
              entries={group}
              isToday={day === todayKey}
              zone={zone}
            />
          ))
        : types.map(([type, group]) => (
            <Group
              key={type}
              id={type}
              title={typeLabel(type)}
              span={fmtSpan(group, zone)}
              entries={group}
              zone={zone}
            />
          ))}
      {calendar && (
        <Button
          variant="outline"
          size="sm"
          className="mt-6"
          onClick={() =>
            downloadIcs(
              `${calendar.umbrella.slug || 'programme'}.ics`,
              buildProgrammeIcs(calendar.umbrella, calendar.children, calendar.location),
            )
          }
        >
          <TransitIcon name="events" size={16} className="mr-2" />
          {t('events.programme.addToCalendar', 'Add programme to calendar')}
        </Button>
      )}
    </div>
  );
}
