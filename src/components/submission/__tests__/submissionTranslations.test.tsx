/**
 * @vitest-environment jsdom
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18n from '@/i18n';
import de from '@/i18n/locales/de.json';
import ar from '@/i18n/locales/ar.json';
import ru from '@/i18n/locales/ru.json';
import type { FlyerScanItem, FlyerScanResult } from '@/hooks/useFlyerScan';
import { recurrenceText } from '@/lib/recurrenceText';
import { DuplicateWarning } from '../DuplicateWarning';
import { EventSeriesFields } from '../EventSeriesFields';
import { FlyerScanResults } from '../FlyerScanResults';
import { SeriesCarryover } from '../SeriesCarryover';
import { WatchSiteControl } from '../WatchSiteControl';

vi.mock('@/hooks/useWatchedUrls', () => ({
  useWatchedUrls: () => ({ watches: [], addWatch: { isPending: false, mutateAsync: vi.fn() } }),
}));
vi.mock('@/hooks/submission/useFestivalSearch', () => ({ useFestivalSearch: () => [] }));

const f = (value: unknown) => ({ value, confidence: 0.9, source: 'test' });
const item = {
  detected_type: 'event',
  fields: { title: f('Shakesqueer'), start_date: f('2099-12-29T19:00:00'), is_free: f(true) },
  matches: {
    venue_candidates: [],
    city: null,
    country: null,
    duplicates: [{ id: 'd1', title: 'Shakesqueer', score: 0.8, type: 'event' }],
    duplicate_events: [],
    duplicate_venues: [],
  },
} as unknown as FlyerScanItem;

beforeAll(async () => {
  for (const [lang, bundle] of Object.entries({ de, ar, ru })) {
    i18n.addResourceBundle(lang, 'translation', bundle, true, true);
  }
  await i18n.changeLanguage('de');
}, 30000);
afterAll(() => i18n.changeLanguage('en'));

describe('submission components in German', () => {
  it('scan results', () => {
    const result = { source_file: 'a.png', image_url: null, items: [item, item] };
    const { container } = render(
      <FlyerScanResults
        results={[result as unknown as FlyerScanResult]}
        onSubmitBatch={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    const text = container.textContent ?? '';
    for (const s of [
      '2 Einträge gefunden',
      'Verwerfen',
      'Möglicherweise schon im Guide',
      'Verknüpfen',
      'Beginn',
      'Stadt',
      'Eintritt frei',
      'Kein Ort',
      '2 Einträge senden',
    ]) {
      expect(text).toContain(s);
    }
    expect(text).not.toMatch(/submission\.|Found|Dismiss|Submit|Possible match|Title|Venue/);
  });

  it('series, duplicate, carry-over and watch controls', () => {
    const { container } = render(
      <>
        <WatchSiteControl url="https://example.org" />
        <DuplicateWarning
          submissionTypeId="event"
          matches={[{ id: '1', title: 'X', slug: 'x', city: null, country: null } as never]}
        />
        <SeriesCarryover editions={[{ id: '1', title: 'X' } as never]} onClone={vi.fn()} />
        <EventSeriesFields
          data={{ recurrence_rule: { freq: 'MONTHLY', interval: 1, byDay: ['SA'], bySetPos: 1 } }}
          setFields={vi.fn()}
        />
      </>,
    );
    expect(screen.getByText('Diese Website beobachten')).toBeInTheDocument();
    expect(screen.getByText('Schon im Queer Guide?')).toBeInTheDocument();
    expect(screen.getByText('Neue Ausgabe von „X“?')).toBeInTheDocument();
    expect(screen.getByText('Monatlich am ersten Samstag')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/submission\.|Watch|Repeats|festival or/);
  });
});

describe('plural forms and recurrence text', () => {
  it.each([
    ['ru', 3, 'Найдено 3 записи'],
    ['ru', 5, 'Найдено 5 записей'],
    ['ar', 2, 'عُثر على عنصرين'],
    ['ar', 3, 'عُثر على 3 عناصر'],
    ['ar', 11, 'عُثر على 11 عنصرًا'],
  ])('%s with %i', (lng, count, expected) => {
    expect(i18n.t('submission.results.found', { lng, count })).toBe(expected);
  });

  it('writes weekly rules in English and German', () => {
    const rule = { freq: 'WEEKLY' as const, interval: 2, byDay: ['MO', 'FR'] };
    expect(recurrenceText(rule, i18n.getFixedT('en'), 'en')).toBe('Every 2 weeks on Mon, Fri');
    expect(recurrenceText(rule, i18n.getFixedT('de'), 'de')).toBe('Alle 2 Wochen: Mo, Fr');
  });
});
