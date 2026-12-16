import { describe, expect, it } from 'vitest';
import {
  EMPTY_CRUISE_REVIEW_CHOICE,
  EMPTY_CRUISE_SUBMISSION,
  addDays,
  applyCruiseReviewChoice,
  blankCruisePort,
  buildCruiseSubmissionData,
  changeRequestTarget,
  draftFromManagedCruise,
  effectiveCruiseChoice,
  cruiseNights,
  cruiseReviewReady,
  unresolvedPorts,
  validateCruiseStep,
  validateCruiseSubmission,
  type CruiseSubmissionDraft,
} from '@/lib/cruiseSubmission';

const port = (over: Partial<ReturnType<typeof blankCruisePort>> = {}) => ({
  ...blankCruisePort(false, 1),
  ...over,
});

const valid = (): CruiseSubmissionDraft => ({
  ...EMPTY_CRUISE_SUBMISSION,
  organizer_name: 'Atlantis Events',
  organizer_website: 'https://atlantisevents.com',
  ship_name: 'Resilient Lady',
  cruise_line: 'Virgin Voyages',
  sailing_type: 'full_charter',
  crowd: 'mostly_men',
  region: 'caribbean',
  start_date: '2027-02-01',
  end_date: '2027-02-08',
  ports: [
    port({
      city_id: 'miami',
      city_name: 'Miami',
      country_name: 'United States',
      depart_time: '16:30',
    }),
    port({ key: 'sea', is_sea_day: true, day_number: '2', port_date: '2027-02-02' }),
    port({ key: 'cozumel', day_number: '3', city_id: 'cozumel', city_name: 'Cozumel' }),
  ],
  price_min: '1899',
  currency: 'USD',
  price_includes: ['taxes'],
  booking_status: 'on_sale',
  ticket_url: 'https://atlantisevents.com/cruise',
});

describe('cruiseNights / addDays', () => {
  it('counts nights between dates and refuses reversed or malformed input', () => {
    expect(cruiseNights('2027-02-01', '2027-02-08')).toBe(7);
    expect(cruiseNights('2027-02-01', '2027-02-01')).toBe(0);
    expect(cruiseNights('2027-02-08', '2027-02-01')).toBeNull();
    expect(cruiseNights('', '2027-02-01')).toBeNull();
  });
  it('adds days across a month end', () => {
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
    expect(addDays('', 1)).toBe('');
  });
});

describe('validateCruiseStep', () => {
  it('accepts a complete sailing', () => {
    expect(validateCruiseSubmission(valid())).toEqual({});
  });

  it('requires operator, ship, the three vocabularies and both dates', () => {
    const e = validateCruiseStep('cruise-sailing', EMPTY_CRUISE_SUBMISSION);
    expect(Object.keys(e).sort()).toEqual(
      [
        'cruise-crowd',
        'cruise-end',
        'cruise-organizer',
        'cruise-region',
        'cruise-sailing-type',
        'cruise-ship',
        'cruise-start',
      ].sort(),
    );
  });

  it('accepts a picked operator without a typed name', () => {
    const d = { ...valid(), organizer_name: '', organizer_id: 'org-1' };
    expect(validateCruiseStep('cruise-sailing', d)['cruise-organizer']).toBeUndefined();
  });

  it('refuses a return before departure and sailings over 120 nights', () => {
    expect(
      validateCruiseStep('cruise-sailing', { ...valid(), end_date: '2027-01-30' })['cruise-end'],
    ).toBe('endBeforeStart');
    expect(
      validateCruiseStep('cruise-sailing', { ...valid(), end_date: '2027-07-01' })['cruise-end'],
    ).toBe('tooLong');
  });

  it('refuses a vocabulary value the database CHECK would reject', () => {
    const d = { ...valid(), crowd: 'everyone' as unknown as CruiseSubmissionDraft['crowd'] };
    expect(validateCruiseStep('cruise-sailing', d)['cruise-crowd']).toBe('choose');
  });

  it('needs a route that starts in port', () => {
    expect(validateCruiseStep('cruise-route', { ...valid(), ports: [] })['cruise-ports']).toBe(
      'portsRequired',
    );
    const sea = port({ is_sea_day: true });
    expect(
      validateCruiseStep('cruise-route', { ...valid(), ports: [sea, valid().ports[0]] })[
        'cruise-ports'
      ],
    ).toBe('startsInPort');
  });

  it('flags days going backwards, dates outside the sailing and a port with no city', () => {
    const d = valid();
    d.ports = [
      port({ key: 'a', day_number: '3', city_id: 'x', city_name: 'X' }),
      port({ key: 'b', day_number: '2', port_date: '2027-03-01' }),
    ];
    const e = validateCruiseStep('cruise-route', d);
    expect(e['cruise-port-b-day']).toBe('dayOrder');
    expect(e['cruise-port-b-date']).toBe('outsideSailing');
    expect(e['cruise-port-b-city']).toBe('portCity');
  });

  it('accepts a port the submitter typed but we could not find', () => {
    const d = valid();
    d.ports[2] = { ...d.ports[2], city_id: null, city_name: 'Roatán', unresolved: true };
    expect(validateCruiseStep('cruise-route', d)).toEqual({});
  });

  it('needs a booking link and status, and a numeric price', () => {
    const e = validateCruiseStep('cruise-booking', {
      ...valid(),
      ticket_url: 'atlantis',
      booking_status: '',
      price_min: '1.899,00',
    });
    expect(e['cruise-ticket-url']).toBe('url');
    expect(e['cruise-booking-status']).toBe('choose');
    expect(e['cruise-price']).toBe('price');
  });

  it('asks an operator employee for an email', () => {
    expect(
      validateCruiseStep('cruise-contact', { ...valid(), works_for_operator: true })[
        'cruise-contact-email'
      ],
    ).toBe('emailForOperator');
  });
});

describe('buildCruiseSubmissionData', () => {
  it('puts the title on top and everything cruise-specific under cruise', () => {
    const data = buildCruiseSubmissionData({ title: '  Atlantis Caribbean ' }, valid());
    expect(data.title).toBe('Atlantis Caribbean');
    expect(data.event_type).toBe('cruise');
    expect(data.price_min).toBe(1899);
    expect(data.cruise.sailing.nights).toBe(7);
    expect(data.cruise.organizer).toEqual({
      organization_id: null,
      name: 'Atlantis Events',
      website: 'https://atlantisevents.com',
    });
  });

  it('strips city and times from sea days, so the ports CHECK cannot fail', () => {
    const d = valid();
    d.ports[1] = { ...d.ports[1], city_id: 'stale', arrive_time: '08:00', is_overnight: true };
    const sea = buildCruiseSubmissionData({ title: 'x' }, d).cruise.ports[1];
    expect(sea).toMatchObject({
      is_sea_day: true,
      city_id: null,
      arrive_time: null,
      is_overnight: false,
    });
  });

  it('drops currency when there is no price', () => {
    const data = buildCruiseSubmissionData({ title: 'x' }, { ...valid(), price_min: '' });
    expect(data.price_min).toBeNull();
    expect(data.currency).toBeNull();
  });
});

describe('review choice', () => {
  it('reports unresolved ports and becomes ready once each one is picked', () => {
    const d = valid();
    d.ports[2] = { ...d.ports[2], city_id: null, city_name: 'Roatán', unresolved: true };
    const data = buildCruiseSubmissionData({ title: 'x' }, d);
    expect(unresolvedPorts(data)).toEqual([2]);
    expect(cruiseReviewReady(data, EMPTY_CRUISE_REVIEW_CHOICE)).toBe(false);

    const choice = {
      eventId: null,
      resolved: { 2: { city_id: 'roatan', city_name: 'Roatán', country_name: 'Honduras' } },
    };
    expect(cruiseReviewReady(data, choice)).toBe(true);
    expect(applyCruiseReviewChoice(data, choice).cruise.ports[2].city_id).toBe('roatan');
    // The stored payload is not mutated.
    expect(data.cruise.ports[2].city_id).toBeNull();
  });

  it('never gives a sea day a city', () => {
    const data = buildCruiseSubmissionData({ title: 'x' }, valid());
    const choice = {
      eventId: null,
      resolved: { 1: { city_id: 'nope', city_name: 'Nope', country_name: 'Nowhere' } },
    };
    expect(applyCruiseReviewChoice(data, choice).cruise.ports[1].city_id).toBeNull();
  });
});

describe('operator change requests', () => {
  const managed = {
    event_id: 'ev',
    claim_id: 'cl',
    organization_id: 'org',
    organization_name: 'Atlantis Events',
    title: 'Atlantis Caribbean',
    slug: 'atl',
    start_date: '2027-02-01T05:00:00+00:00',
    end_date: '2027-02-08T17:00:00+00:00',
    description: null,
    ticket_url: 'https://a.example',
    price_min: 1999,
    currency: 'USD',
    updated_at: '2026-12-16T10:00:00+00:00',
    ship_name: 'Resilient Lady',
    booking_status: 'limited' as const,
    status_checked_at: null,
    price_includes: ['taxes'],
    change_pending: false,
  };

  it('prefills the draft with the published cruise, organiser fixed', () => {
    const d = draftFromManagedCruise(
      managed,
      {
        ship_name: 'Resilient Lady',
        cruise_line: 'Virgin Voyages',
        sailing_type: 'full_charter',
        crowd: 'mostly_men',
        region: 'caribbean',
        booking_status: 'limited',
        price_includes: ['taxes'],
        ports: [
          {
            day_number: 1,
            port_date: '2027-02-01',
            is_sea_day: false,
            arrive_time: null,
            depart_time: '16:30:00',
            is_overnight: false,
            status: 'scheduled',
            note: null,
            city: { id: 'miami', name: 'Miami' },
            country: { name: 'United States' },
          },
        ],
      },
      'ops@atlantis.example',
    );
    expect(d).toMatchObject({
      organizer_id: 'org',
      organizer_name: 'Atlantis Events',
      start_date: '2027-02-01',
      end_date: '2027-02-08',
      price_min: '1999',
      works_for_operator: true,
    });
    expect(d.ports[0]).toMatchObject({ city_id: 'miami', depart_time: '16:30' });
    // A complete published cruise validates as-is, so an operator can change one thing.
    expect(validateCruiseSubmission(d)).toEqual({});
  });

  it('targets its own event until the reviewer chooses otherwise', () => {
    const data = {
      ...buildCruiseSubmissionData({ title: 'x' }, valid()),
      change_request: true,
      target_event_id: 'ev',
    };
    expect(changeRequestTarget(data)).toBe('ev');
    expect(effectiveCruiseChoice(data, EMPTY_CRUISE_REVIEW_CHOICE).eventId).toBe('ev');
    expect(
      effectiveCruiseChoice(data, { eventId: null, resolved: {}, touched: true }).eventId,
    ).toBeNull();
    const plain = buildCruiseSubmissionData({ title: 'x' }, valid());
    expect(changeRequestTarget(plain)).toBeNull();
    expect(effectiveCruiseChoice(plain, EMPTY_CRUISE_REVIEW_CHOICE).eventId).toBeNull();
  });
});
