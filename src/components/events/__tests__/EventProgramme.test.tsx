import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { EventProgramme } from '@/components/events/EventProgramme';
import {
  byType,
  isParade,
  programmeDayOf,
  programmeGroupKey,
  shouldOfferTypeToggle,
} from '@/utils/eventProgrammeView';
import type { ProgrammeChild } from '@/utils/prideProgramme';

/**
 * The defect these exist for: the three Pride lanes keyed on `pride_subtypes`, which
 * is NULL on every child in the corpus, so every child fell to the `week` lane — and
 * this component renders for ANY umbrella. A Madrid New Year's Eve party was
 * published under a heading reading "Pride Week". Measured 8 of 8, twice.
 */

let seq = 0;
const child = (over: Partial<ProgrammeChild> = {}): ProgrammeChild => ({
  id: `c${seq++}`,
  slug: `slug-${seq}`,
  title: `Child ${seq}`,
  start_date: '2026-09-11T19:00:00',
  ...over,
});

function mount(entries: ProgrammeChild[]) {
  return render(
    <MemoryRouter>
      <EventProgramme entries={entries} />
    </MemoryRouter>,
  );
}

describe('the Pride Week mislabel cannot come back', () => {
  it('preserves a real UTC-midnight screening as its local evening clock', () => {
    render(
      <MemoryRouter>
        <EventProgramme
          timeZone="America/New_York"
          entries={[
            child({
              title: 'Evening screening',
              start_date: '2026-11-21T00:00:00Z',
              end_date: null,
              date_precision: 'datetime',
            }),
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('19:00')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fri, 20 Nov' })).toBeInTheDocument();
  });
  it.each(['Europe/Ljubljana', 'America/Los_Angeles'])(
    'keeps date-only entries untimed in %s',
    (timeZone) => {
      render(
        <MemoryRouter>
          <EventProgramme
            timeZone={timeZone}
            entries={[
              child({
                title: 'Online film',
                start_date: '2026-12-06T00:00:00Z',
                date_precision: 'day',
                end_date: null,
              }),
            ]}
          />
        </MemoryRouter>,
      );
      expect(screen.getByRole('heading', { name: 'Sun, 6 Dec' })).toBeInTheDocument();
      expect(screen.queryByText(/^(01:00|16:00)$/)).not.toBeInTheDocument();
      expect(screen.getByText('Online film')).toBeInTheDocument();
    },
  );
  it('never renders a Pride-lane heading for children with no subtypes', () => {
    mount([
      child({ title: "WE Party Madrid New Year's Eve Party", pride_subtypes: null }),
      child({ title: "WE NYF Madrid New Year's Day Party", pride_subtypes: null }),
    ]);

    expect(screen.queryByText(/Pride Week/i)).not.toBeInTheDocument();
    // Positive control: the rows must actually be on screen, or "no Pride Week"
    // is also true of a component that rendered nothing at all.
    expect(screen.getByText(/New Year's Eve Party/)).toBeInTheDocument();
  });

  it('groups by day instead', () => {
    mount([
      child({ title: 'Thursday thing', start_date: '2026-09-10T19:00:00' }),
      child({ title: 'Friday thing', start_date: '2026-09-11T19:00:00' }),
    ]);
    expect(screen.getByText(/Thu, 10 Sep/)).toBeInTheDocument();
    expect(screen.getByText(/Fri, 11 Sep/)).toBeInTheDocument();
  });
});

describe('the parade pin', () => {
  it('uses the parade local day when its UTC end crosses midnight', () => {
    render(
      <MemoryRouter>
        <EventProgramme
          timeZone="America/Chicago"
          entries={[
            child({
              title: 'Dallas Sunset Parade',
              programme_role: 'parade',
              start_date: '2027-06-05T23:45:00Z',
              end_date: '2027-06-06T02:00:00Z',
              date_precision: 'datetime',
            }),
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('5 Jun')).toBeInTheDocument();
    expect(screen.queryByText(/6 Jun/)).not.toBeInTheDocument();
    expect(screen.getByText('18:45')).toBeInTheDocument();
  });
  it('keeps date-only parade days independent of negative timezone offsets', () => {
    render(
      <MemoryRouter>
        <EventProgramme
          timeZone="America/Chicago"
          entries={[
            child({
              title: 'Date-only parade',
              programme_role: 'parade',
              start_date: '2027-06-05T00:00:00Z',
              end_date: null,
              date_precision: 'day',
            }),
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('5 Jun')).toBeInTheDocument();
    expect(screen.queryByText('4 Jun')).not.toBeInTheDocument();
  });
  it('pins a parade above the timetable and does not repeat it below', () => {
    mount([
      child({ title: 'The Parade', pride_subtypes: ['parade'] }),
      child({ title: 'Afterparty', pride_subtypes: null }),
    ]);

    expect(screen.getByRole('heading', { name: /Parade/ })).toBeInTheDocument();
    // Once, not twice — a pinned child that also appears in its day group reads as
    // two separate events.
    expect(screen.getAllByText('The Parade')).toHaveLength(1);
  });

  it('renders no parade heading when nothing is a parade', () => {
    mount([child({ title: 'Just a party' })]);
    expect(screen.queryByRole('heading', { name: /Parade/ })).not.toBeInTheDocument();
  });
});

describe('the by-type toggle', () => {
  // Measured on the corpus when this shipped: every umbrella's children share one
  // event_type and the largest programme is 3 children, so the toggle is dormant
  // everywhere today. That is deliberate — a control that reveals a single group is
  // a control that does nothing.
  it('is absent for a small programme', () => {
    mount([child({ event_type: 'party' }), child({ event_type: 'concert' })]);
    expect(screen.queryByRole('button', { name: /By type/i })).not.toBeInTheDocument();
  });

  it('is absent when every child shares one type, however many there are', () => {
    mount(Array.from({ length: 9 }, () => child({ event_type: 'party' })));
    expect(screen.queryByRole('button', { name: /By type/i })).not.toBeInTheDocument();
  });

  it('appears and regroups once a programme is big and mixed', async () => {
    mount([
      ...Array.from({ length: 4 }, (_, i) =>
        child({ event_type: 'party', title: `Party ${i}`, start_date: '2026-09-11T22:00:00' }),
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        child({
          event_type: 'workshop',
          title: `Workshop ${i}`,
          start_date: '2026-09-12T14:00:00',
        }),
      ),
    ]);

    const toggle = screen.getByRole('button', { name: /By type/i });
    expect(toggle).toBeInTheDocument();
    // Day view first.
    expect(screen.getByText(/Fri, 11 Sep/)).toBeInTheDocument();

    await userEvent.click(toggle);
    expect(screen.getByRole('heading', { name: /^Party$/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Workshop$/ })).toBeInTheDocument();
    expect(screen.queryByText(/Fri, 11 Sep/)).not.toBeInTheDocument();
  });
});

describe('time rendering', () => {
  it('does not invent 02:00 for the date-only Basel Pride Walk and preserves a true midnight clock', () => {
    render(
      <MemoryRouter>
        <EventProgramme
          timeZone="Europe/Zurich"
          entries={[
            child({
              title: 'Basel tickt bunt: Pride Walk',
              start_date: '2027-06-26T00:00:00Z',
              date_precision: 'day',
            }),
            child({
              title: 'Confirmed midnight event',
              start_date: '2027-06-26T22:00:00Z',
              date_precision: 'datetime',
            }),
          ]}
        />
      </MemoryRouter>,
    );
    const walk = screen.getByText('Basel tickt bunt: Pride Walk').closest('li');
    expect(walk).toHaveTextContent('Sat');
    expect(walk).not.toHaveTextContent('02:00');
    expect(screen.getByText('Confirmed midnight event').closest('li')).toHaveTextContent('00:00');
  });
  it('prints no clock time for a midnight start', () => {
    mount([child({ title: 'All day', start_date: '2026-09-11T00:00:00' })]);
    // Falls back to the weekday rather than inventing "00:00".
    expect(screen.queryByText('00:00')).not.toBeInTheDocument();
    expect(screen.getByText('All day')).toBeInTheDocument();
  });

  it('prints the clock time when there is one', () => {
    mount([child({ title: 'Evening', start_date: '2026-09-11T19:30:00' })]);
    expect(screen.getByText('19:30')).toBeInTheDocument();
  });
});

describe('byType', () => {
  it('buckets an unclassified child as other rather than hiding it', () => {
    const groups = byType([child({ event_type: null }), child({ event_type: 'party' })]);
    expect(groups.map(([k]) => k).sort()).toEqual(['other', 'party']);
  });

  it('orders the largest group first', () => {
    const groups = byType([
      child({ event_type: 'party' }),
      child({ event_type: 'party' }),
      child({ event_type: 'film' }),
    ]);
    expect(groups[0][0]).toBe('party');
  });
});

describe('isParade', () => {
  it('counts a rally as a parade', () => {
    expect(isParade(child({ pride_subtypes: ['rally'] }))).toBe(true);
  });
  it('is false for no subtypes', () => {
    expect(isParade(child({ pride_subtypes: null }))).toBe(false);
  });
});

describe('shouldOfferTypeToggle', () => {
  it('needs both size and variety', () => {
    const nine = (type: string) => Array.from({ length: 9 }, () => child({ event_type: type }));
    expect(shouldOfferTypeToggle(nine('party'))).toBe(false);
    expect(
      shouldOfferTypeToggle([...nine('party').slice(0, 5), child({ event_type: 'film' })]),
    ).toBe(true);
  });
});

describe('programme roles', () => {
  it('pins a child whose role is parade, with no Pride subtype at all', () => {
    expect(isParade(child({ programme_role: 'parade', pride_subtypes: null }))).toBe(true);
  });

  it('groups by role when set, falling back to event_type', () => {
    expect(programmeGroupKey(child({ programme_role: 'workshop', event_type: 'party' }))).toBe(
      'workshop',
    );
    expect(programmeGroupKey(child({ programme_role: null, event_type: 'party' }))).toBe('party');
    expect(programmeGroupKey(child({}))).toBe('other');
  });

  it('labels a role group with the role vocabulary', async () => {
    mount([
      ...Array.from({ length: 4 }, () => child({ programme_role: 'main_party' })),
      ...Array.from({ length: 3 }, () => child({ programme_role: 'workshop' })),
    ]);
    await userEvent.click(screen.getByRole('button', { name: /By type/i }));
    expect(screen.getByRole('heading', { name: /^Main party$/ })).toBeInTheDocument();
  });

  it('marks a satellite event in text, and only that one', () => {
    mount([
      child({ title: 'Official', programme_official: true }),
      child({ title: 'Fringe', programme_official: false }),
    ]);
    expect(screen.getAllByText('Satellite')).toHaveLength(1);
  });
});

describe('programmeDayOf', () => {
  it('counts calendar days, so a late start stays on its own day', () => {
    expect(
      programmeDayOf('2027-09-10T23:00:00', '2027-09-08T10:00:00', '2027-09-12T23:00:00'),
    ).toEqual({ day: 3, of: 5 });
  });
  it('refuses a single-day umbrella and a child outside the span', () => {
    expect(programmeDayOf('2027-09-08T20:00:00', '2027-09-08T10:00:00', null)).toBeNull();
    expect(
      programmeDayOf('2027-09-20T20:00:00', '2027-09-08T10:00:00', '2027-09-12T10:00:00'),
    ).toBeNull();
  });
});

describe('programme times state their time zone', () => {
  it('shows times and days in the event zone and says so', () => {
    render(
      <MemoryRouter>
        <EventProgramme
          timeZone="Australia/Melbourne"
          entries={[child({ title: 'Opening', start_date: '2027-01-17T09:30:00Z' })]}
        />
      </MemoryRouter>,
    );
    // 09:30 UTC is 20:30 the same day in Melbourne (AEDT, UTC+11).
    expect(screen.getByText('20:30')).toBeInTheDocument();
    expect(screen.getByText(/Sun, 17 Jan/)).toBeInTheDocument();
    expect(screen.getByText(/Times are local to the event \(/)).toBeInTheDocument();
  });

  it('falls back to the reader’s zone, labelled as such', () => {
    mount([child({ title: 'Opening' })]);
    expect(screen.getByText(/Times are in your time zone/)).toBeInTheDocument();
  });
});
