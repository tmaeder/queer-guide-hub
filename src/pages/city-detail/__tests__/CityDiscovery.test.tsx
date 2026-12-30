// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { CityDistricts, CityEventsTab, CityVenuesTab } from '../CityVenuesTab.parts';
import { useEventTypeOptions } from '@/lib/eventTypes';

const vocabulary = vi.hoisted(() => ({
  language: 'en',
  managed: undefined as { value: string; label: string }[] | undefined,
}));
const german: Record<string, string> = {
  'eventTypes.fetish': 'Fetisch',
  'eventTypes.other': 'Sonstiges',
};
vi.mock('@/hooks/useManagedOptions', () => ({
  useVocabularyOptions: (
    source: { table: string },
    fallback: { value: string; label: string }[],
  ) => (source.table === 'event_types' ? (vocabulary.managed ?? fallback) : fallback),
  useClassificationOptions: (_taxonomy: string, fallback: { value: string; label: string }[]) =>
    fallback,
  classificationSource: (taxonomy: string) => ({ table: taxonomy }),
  useManagedLabel: (_source: unknown, _value: unknown, fallback: string) => fallback,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: vocabulary.language },
    t: (
      key: string,
      fallback: string | { defaultValue: string },
      values?: Record<string, string | number>,
    ) =>
      (vocabulary.language === 'de' && german[key]) ||
      (typeof fallback === 'object'
        ? fallback.defaultValue
        : fallback.replace(/{{(\w+)}}/g, (_, name) => String(values?.[name] ?? ''))),
  }),
}));
vi.mock('@/components/ui/Image', () => ({
  Image: ({ alt, src }: { alt: string; src?: string }) => (
    <span role="img" aria-label={alt} data-source={src || 'station-placeholder'} />
  ),
}));

afterEach(() => {
  cleanup();
  vocabulary.language = 'en';
  vocabulary.managed = undefined;
  vi.useRealTimers();
});
const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('city galleries and filters', () => {
  it('combines venue name search with category filtering and recovers from no matches', () => {
    wrap(
      <CityVenuesTab
        venues={[
          { id: '1', name: 'Rainbow Café', slug: 'rainbow', category: 'cafe' },
          { id: '2', name: 'Rainbow Bar', slug: 'bar', category: 'bar' },
          { id: '3', name: 'Another Bar', slug: 'another', category: 'bar' },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bar' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search places' }), {
      target: { value: 'Rainbow' },
    });
    expect(screen.getByRole('link', { name: /Rainbow Bar/ })).toHaveAttribute(
      'href',
      '/venues/bar',
    );
    expect(screen.queryByRole('link', { name: /Rainbow Café/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Another/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no such stop' } });
    expect(screen.getByRole('status')).toHaveTextContent('No matches');
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(screen.getAllByRole('link')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'All places' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
  it('can discover places beyond the first six tiles', () => {
    wrap(
      <CityVenuesTab
        venues={Array.from({ length: 14 }, (_, i) => ({
          id: String(i),
          name: `Place ${i}`,
          slug: `place-${i}`,
          category: 'bar',
        }))}
      />,
    );
    expect(screen.getAllByRole('link')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'More places' }));
    expect(screen.getAllByRole('link')).toHaveLength(12);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Place 13' } });
    expect(screen.getByRole('link', { name: /Place 13/ })).toBeInTheDocument();
  });
  it('groups departures by type, sorts within each group, and combines type and free filters', () => {
    wrap(
      <CityEventsTab
        events={[
          {
            id: 'late',
            title: 'Late party',
            slug: 'late',
            event_type: 'party',
            start_date: '2099-11-10',
            is_free: false,
          },
          {
            id: 'drag',
            title: 'Drag show',
            slug: 'drag',
            event_type: 'drag',
            start_date: '2099-10-10',
            is_free: true,
          },
          {
            id: 'early',
            title: 'Early party',
            slug: 'early',
            event_type: 'party',
            start_date: '2099-10-09',
            is_free: true,
          },
        ]}
      />,
    );
    const party = screen.getByRole('region', { name: 'Party' });
    expect(
      within(party)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([expect.stringContaining('Early party'), expect.stringContaining('Late party')]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Event type' }), {
      target: { value: 'party' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Free only' }));
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Early party/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'When' }), {
      target: { value: 'today' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('No matches');
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });

  it.each([
    ['en', 'Fetish', 'Other'],
    ['de', 'Fetisch', 'Sonstiges'],
  ])(
    'keeps %s event headings readable and localized once managed choices arrive',
    (language, fetish, other) => {
      vocabulary.language = language;
      const events = [
        { id: 'f1', title: 'First', event_type: 'fetish', start_date: '2099-01-01' },
        { id: 'f2', title: 'Second', event_type: 'fetish', start_date: '2099-01-02' },
        { id: 'o1', title: 'Third', event_type: 'other', start_date: '2099-01-03' },
      ];
      const { rerender } = wrap(<CityEventsTab events={events} />);
      const assertHeadings = () => {
        const region = screen.getByRole('region', { name: fetish });
        const heading = within(region).getByRole('heading', { level: 3, name: `${fetish} 2` });
        expect(heading.textContent).toBe(`${fetish} 2`);
        expect(heading.previousElementSibling).toHaveAttribute('aria-hidden', 'true');
        expect(heading.previousElementSibling?.textContent).toBe('E');
        expect(screen.getByRole('heading', { level: 3, name: `${other} 1` }).textContent).toBe(
          `${other} 1`,
        );
      };
      assertHeadings();
      vocabulary.managed = [
        { value: 'fetish', label: 'Fetish' },
        { value: 'other', label: 'Other' },
      ];
      rerender(
        <MemoryRouter>
          <CityEventsTab events={events} />
        </MemoryRouter>,
      );
      assertHeadings();
    },
  );

  it('preserves managed renames, unknown, inactive and saved legacy choices and order', () => {
    vocabulary.language = 'de';
    vocabulary.managed = [
      { value: 'custom', label: 'Custom managed type' },
      { value: 'fetish', label: 'Alternative name' },
      { value: 'other', label: 'Other' },
      { value: 'party', label: 'Party (inactive)' },
      { value: 'legacy', label: 'legacy (existing)' },
    ];
    const { result } = renderHook(() => useEventTypeOptions('legacy'));
    expect(result.current).toEqual([
      { value: 'custom', label: 'Custom managed type' },
      { value: 'fetish', label: 'Alternative name' },
      { value: 'other', label: 'Sonstiges' },
      { value: 'party', label: 'Party (inactive)' },
      { value: 'legacy', label: 'legacy (existing)' },
    ]);
  });

  it('lists one event per type flat, in date order, without a heading per event', () => {
    // Columbus on prod: three upcoming events of three types rendered as
    // "Other 1", "Pride 1", "Festival 1".
    wrap(
      <CityEventsTab
        events={[
          { id: 'p', title: 'Pride', slug: 'p', event_type: 'pride', start_date: '2099-06-19' },
          { id: 'o', title: 'Monday', slug: 'o', event_type: 'other', start_date: '2099-01-05' },
          { id: 'f', title: 'Fest', slug: 'f', event_type: 'festival', start_date: '2099-06-20' },
        ]}
      />,
    );
    expect(screen.queryAllByRole('region')).toHaveLength(0);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      expect.stringContaining('Monday'),
      expect.stringContaining('Pride'),
      expect.stringContaining('Fest'),
    ]);
  });

  it('labels ongoing events by their end date rather than presenting a historical start as a departure', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-10T12:00:00Z'));
    wrap(
      <CityEventsTab
        events={[
          {
            id: 'ongoing',
            title: 'Festival',
            slug: 'festival',
            event_type: 'festival',
            start_date: '2026-10-01',
            end_date: '2026-10-12',
          },
          {
            id: 'standing',
            title: 'Weekly sauna night',
            slug: 'weekly',
            event_type: 'party',
            start_date: '2022-01-01',
            end_date: '2027-06-30',
          },
        ]}
      />,
    );
    expect(screen.getByText('Until')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /October 12/ })).toBeInTheDocument();
    expect(screen.queryByText(/2022/)).not.toBeInTheDocument();
    // A multi-year standing schedule is not an upcoming departure.
    expect(screen.queryByText('Weekly sauna night')).not.toBeInTheDocument();
  });

  it('keeps other event types discoverable when one type dominates the earliest dates', () => {
    const parties = Array.from({ length: 18 }, (_, i) => ({
      id: `party-${i}`,
      title: `Party ${i}`,
      slug: `party-${i}`,
      event_type: 'party',
      start_date: '2099-01-01',
    }));
    wrap(
      <CityEventsTab
        events={[
          ...parties,
          {
            id: 'drag',
            title: 'Drag show',
            slug: 'drag',
            event_type: 'drag',
            start_date: '2099-03-01',
          },
        ]}
      />,
    );
    expect(screen.getByRole('region', { name: 'Drag' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Party' })).getAllByRole('link')).toHaveLength(
      3,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More departures: Party' }));
    expect(screen.getByRole('combobox', { name: 'Event type' })).toHaveValue('party');
    expect(screen.getAllByRole('link')).toHaveLength(12);
  });

  it('shows district photos, descriptions and a placeholder without inventing imagery', () => {
    wrap(
      <CityDistricts
        villages={[
          {
            id: '1',
            name: 'Schöneberg',
            slug: 'schoneberg',
            image_url: 'https://example.com/photo.jpg',
            description: 'Local community.',
          },
          { id: '2', name: 'Kreuzberg', slug: 'kreuzberg', image_url: null },
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Schöneberg' })).toHaveAttribute(
      'data-source',
      'https://example.com/photo.jpg',
    );
    expect(screen.getByRole('img', { name: 'Kreuzberg' })).toHaveAttribute(
      'data-source',
      'station-placeholder',
    );
    expect(screen.getByText('Local community.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Schöneberg/ })).toHaveAttribute(
      'href',
      '/villages/schoneberg',
    );
  });
});

describe('topCategories', () => {
  it('orders types by how many venues carry them and drops absent ones', async () => {
    const { topCategories } = await import('../CityVenuesTab.parts');
    const options = [
      { value: 'bar', label: 'Bar' },
      { value: 'sauna', label: 'Sauna' },
      { value: 'club', label: 'Club' },
      { value: 'shop', label: 'Shop' },
    ];
    expect(
      topCategories(options, ['club', 'bar', 'club', 'sauna', 'club', 'bar']).map((o) => o.value),
    ).toEqual(['club', 'bar', 'sauna']);
  });
});
