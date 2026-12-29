import { describe, expect, it } from 'vitest';
import {
  boundedInt,
  cleanDescription,
  contentPatch,
  imageCandidates,
  mapConcurrent,
  sourceUrls,
  sourceCancellation,
  storedDescription,
  structuredEvent,
  supportedContentPatch,
  hasUnverifiedLongRange,
  sourceArtwork,
} from '../../../supabase/functions/_shared/event-gap-core';

import {
  eventAccessibilityOccurrence,
  eventAccessibilityPromptExcerpt,
  eventAccessibilityEvidence,
} from '../../../supabase/functions/_shared/event-accessibility-evidence';
import { accessibilityEvidenceVerdict } from '../../../supabase/functions/_shared/accessibility-evidence';

const ev = { id: 'fixture', title: 'Queer Arts Night', start_date: '2026-11-03T19:00:00Z' };
const description =
  'A queer arts evening featuring a discussion with named local artists, followed by a live performance and an audience conversation.';

describe('event gap evidence', () => {
  it('reuses raw attributable evidence and rejects generated copies and boilerplate', () => {
    expect(
      storedDescription([{ source_url: 'https://arts.example.org/night', raw: { description } }])
        ?.description,
    ).toBe(description);
    expect(
      storedDescription([
        { source_url: 'https://arts.example.org/night', raw: { enriched: { description } } },
      ]),
    ).toBeNull();
    expect(cleanDescription(`Accept cookies to read our cookie policy. ${description}`)).toBeNull();
  });
  it('rejects markup and decodes source entities exactly once', () => {
    expect(cleanDescription(`<script>alert(1)</script >${description}`)).toBeNull();
    expect(cleanDescription(`<p>${description}</p>`)).toBeNull();
    expect(cleanDescription(`${description} &amp;quot;quoted&amp;quot;`)).toBe(
      `${description} &quot;quoted&quot;`,
    );
  });
  it('falls back to a ticket page when the website is a homepage or unsafe', () => {
    expect(
      sourceUrls(
        {
          ...ev,
          website: 'https://arts.example.org/',
          ticket_url: 'https://tickets.example.org/show',
        },
        [],
      ),
    ).toEqual(['https://tickets.example.org/show']);
    expect(
      sourceUrls(
        {
          ...ev,
          website: 'https://user:secret@arts.example.org/show',
          ticket_url: 'http://127.0.0.1/show',
        },
        [],
      ),
    ).toEqual([]);
  });
  it('uses only the matching JSON-LD event and rejects another occurrence', () => {
    const html = (name: string, startDate = '2026-11-03') =>
      `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'MusicEvent', name, startDate, description }] })}</script>`;
    expect(structuredEvent(html(ev.title), ev)?.description).toBe(description);
    expect(structuredEvent(html('Another Show'), ev)).toBeNull();
    expect(structuredEvent(html(ev.title, '2025-11-03'), ev)).toBeNull();
  });
  it('ignores social-preview images that do not identify the event', () => {
    const html =
      '<meta content="/poster.jpg" property="og:image"><meta name="twitter:image" content="/cover.jpg">';
    expect(imageCandidates(html, ev, 'https://arts.example.org/show')).toEqual([]);
  });
  it('finds relative artwork on the matching structured event and filters private URLs', () => {
    const ld = (startDate: string) =>
      `<script type="application/ld+json">${JSON.stringify({
        '@type': 'Event',
        name: ev.title,
        startDate,
        image: ['/poster.jpg', 'http://localhost/private'],
      })}</script>`;
    expect(
      imageCandidates(ld('2026-11-03T19:00:00Z'), ev, 'https://arts.example.org/show'),
    ).toEqual(['https://arts.example.org/poster.jpg']);
    expect(
      imageCandidates(ld('2026-12-03T19:00:00Z'), ev, 'https://arts.example.org/show'),
    ).toEqual([]);
  });
  it('reads published gay.ch originals through the shared event core', () => {
    const page = 'https://gay.ch/parties/queer-arts-night';
    const original = `${page}/@@download/image/poster.jpg`;
    const html = `<html><head><meta property="og:image" content="${original}">
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Event',
        name: ev.title,
        startDate: ev.start_date,
      })}</script></head><body></body></html>`;
    expect(imageCandidates(html, ev, page)).toEqual([original]);
  });
  it('uses event-owned landscape or portrait artwork with the same minimum edges', () => {
    const source = {
      source_slug: 'agendaq',
      source_url: 'https://www.agendaq.fr/fr/agenda/arts',
      raw: {
        assets: [
          ['bonus', '/assets/events/arts/bonus.jpg', 'image/jpeg', 1200, 800],
          ['small', '/assets/events/arts/small.jpg', 'image/jpeg', 300, 200],
          ['poster', '/assets/events/arts/poster.jpg', 'image/jpeg', 679, 960],
          ['narrow', '/assets/events/arts/narrow.jpg', 'image/jpeg', 449, 1200],
          ['short', '/assets/events/arts/short.jpg', 'image/jpeg', 600, 799],
          ['other', '/assets/events/another/bonus.jpg', 'image/jpeg', 1200, 800],
        ],
      },
    };
    expect(sourceArtwork([source])).toEqual([
      {
        url: 'https://data.agendaq.fr/assets/events/arts/bonus.jpg',
        source_url: source.source_url,
      },
      {
        url: 'https://data.agendaq.fr/assets/events/arts/poster.jpg',
        source_url: source.source_url,
      },
    ]);
    expect(sourceArtwork([{ ...source, source_slug: 'unknown' }])).toEqual([]);
  });
  it('fills gaps only and requires stronger evidence for venue/address', () => {
    const ai = {
      confidence: 0.85,
      description,
      extracted_venue_name: 'Arts Hall',
      target_groups: ['trans'],
      age_restriction: '18+',
    };
    expect(contentPatch(ev, ai)).toEqual({
      description,
      target_groups: ['trans'],
      age_restriction: '18+',
    });
    expect(
      contentPatch({ ...ev, description, target_groups: ['lgbtq'], age_restriction: '21+' }, ai),
    ).toEqual({});
    expect(contentPatch(ev, { ...ai, confidence: 0.4 })).toEqual({});
    expect(contentPatch(ev, { ...ai, confidence: 0.95 }).venue_name).toBe('Arts Hall');
  });
  it('routes multi-year ranges without recurrence evidence to review', () => {
    const now = Date.parse('2026-10-16T12:00:00Z');
    const ranged = { ...ev, start_date: '2023-01-01', end_date: '2027-01-01', is_recurring: false };
    expect(hasUnverifiedLongRange(ranged, now)).toBe(true);
    expect(hasUnverifiedLongRange({ ...ranged, is_recurring: true }, now)).toBe(false);
    expect(
      hasUnverifiedLongRange(
        { ...ranged, schedule: { kind: 'recurrence', confidence: 'feed' } },
        now,
      ),
    ).toBe(false);
    expect(hasUnverifiedLongRange(ev, now)).toBe(false);
  });
  it('passes a conditional age rule on only in the words of the page', () => {
    const rule = '21+ after 10 pm. Under 18s must be accompanied.';
    const page = `Doors 7 pm. ${rule} Cash bar.`;
    const ai = {
      confidence: 0.95,
      age_restriction: rule,
      field_evidence: { age_restriction: rule },
    };
    expect(supportedContentPatch(ev, ai, page)).toEqual({ age_restriction: rule });
    expect(supportedContentPatch(ev, { ...ai, age_restriction: 'Adults later on' }, page)).toEqual(
      {},
    );
    // An editor has already recorded the rule: the plain limit must not come back.
    expect(
      contentPatch({ ...ev, admission_rules: rule }, { ...ai, age_restriction: '21+' }),
    ).toEqual({});
    expect(
      contentPatch({ ...ev, admission_rules: 'ID check' }, { ...ai, age_restriction: '21+' }),
    ).toEqual({ age_restriction: '21+' });
  });
  it('rejects unquoted model claims despite high confidence', () => {
    const ai = { confidence: 0.99, description, extracted_venue_name: 'Invented Hall' };
    expect(supportedContentPatch(ev, ai, description)).toEqual({});
    expect(
      supportedContentPatch(ev, { ...ai, field_evidence: { description } }, description),
    ).toEqual({ description });
    expect(
      supportedContentPatch(
        ev,
        {
          ...ai,
          field_evidence: {
            description: 'A supporting quote that does not actually appear anywhere in the source.',
          },
        },
        description,
      ),
    ).toEqual({});
  });
  it('bounds batch sizes and runs a bounded worker pool while retaining order', async () => {
    expect(boundedInt(-8, 8, 20)).toBe(1);
    expect(boundedInt(Infinity, 8, 20)).toBe(8);
    expect(boundedInt(10000, 8, 20)).toBe(20);
    let running = 0,
      peak = 0;
    const output = await mapConcurrent([1, 2, 3, 4, 5], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 2));
      running--;
      return n * 2;
    });
    expect(output).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
  });
  it('routes only matching dated cancellations to review', () => {
    const ev = { id: 'cancel', title: 'Pride March', start_date: '2027-06-01T12:00:00Z' };
    const page = (
      name: string,
      startDate: string,
      eventStatus = 'https://schema.org/EventCancelled',
    ) =>
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name, startDate, eventStatus })}</script>`;
    expect(sourceCancellation(page(ev.title, ev.start_date), ev)).toBe(
      'https://schema.org/EventCancelled',
    );
    expect(sourceCancellation(page('Another Pride', ev.start_date), ev)).toBeNull();
    expect(sourceCancellation(page(ev.title, '2026-06-01'), ev)).toBeNull();
    expect(sourceCancellation(page(ev.title, 'invalid'), ev)).toBeNull();
    expect(
      sourceCancellation(page(ev.title, ev.start_date, 'https://schema.org/EventScheduled'), ev),
    ).toBeNull();
    expect(sourceCancellation('<p>A different event was cancelled.</p>', ev)).toBeNull();
  });
});

describe('event occurrence-specific accessibility evidence', () => {
  const source = 'https://www.palast.berlin/info/gaeste-mit-behinderung/audiodeskription/';
  const heading = 'Vorstellungen mit Audiodeskription';
  const evening = '08.01.2027 BLINDED by DELIGHT 19:30 Uhr';
  const matinee = '09.01.2027 BLINDED by DELIGHT 15:30 Uhr';
  // Exact factual schedule rows from the organizer, not an inferred rule
  // about every performance or an accessibility page at a different venue.
  const page = [heading, 'Die nächsten Termine', evening, matinee, 'Kartenbuchung'].join(' ');
  const palast = {
    id: 'palast',
    title: 'Blinded by Delight',
    website: 'https://www.palast.berlin/',
    date_status: 'confirmed',
    timezone: 'Europe/Berlin',
    start_date: '2027-01-08T18:30:00Z',
  };
  const ai = (date: string, time: string, quote: string, attrs = ['audio-description']) => ({
    confidence: 0.99,
    extracted_date: date,
    extracted_start_time: time,
    accessibility_attributes: attrs,
    field_evidence: {
      'accessibility_attributes.audio-description': quote,
      accessibility_attributes: quote,
    },
  });
  it('accepts only the official matching local Palast show row, not dates that simply share the title or venue', () => {
    expect(
      eventAccessibilityEvidence(palast, ai('2027-01-08', '19:30', evening), page, source),
    ).toMatchObject({ kept: ['audio-description'], reviewOnly: [{ slug: 'audio-description' }] });
    expect(
      eventAccessibilityEvidence(
        { ...palast, start_date: '2027-01-09T14:30:00Z' },
        ai('2027-01-09', '15:30', matinee),
        page,
        source,
      ),
    ).toMatchObject({ kept: ['audio-description'], reviewOnly: [{ slug: 'audio-description' }] });
    for (const start_date of [
      '2027-01-02T18:30:00Z',
      '2027-01-09T10:00:00Z',
      '2027-01-09T18:30:00Z',
      '2027-01-19T18:30:00Z',
    ]) {
      const candidate = { ...palast, start_date };
      const occurrence = eventAccessibilityOccurrence(candidate)!;
      expect(
        eventAccessibilityEvidence(
          candidate,
          ai(occurrence.date, occurrence.time, matinee),
          page,
          source,
        ).kept,
      ).toEqual([]);
    }
    expect(
      eventAccessibilityEvidence(
        palast,
        ai('2027-01-08', '19:30', evening),
        page,
        'https://www.palast.berlin/show/',
      ).kept,
    ).toEqual([]);
    expect(
      eventAccessibilityEvidence(
        palast,
        ai('2027-01-08', '19:30', evening),
        page,
        'https://directory.example.org/palast',
      ).kept,
    ).toEqual([]);
    expect(
      eventAccessibilityEvidence(
        palast,
        ai('2027-01-08', '19:30', evening),
        page.replace('Die nächsten Termine', 'Other events'),
        source,
      ).kept,
    ).toEqual([]);
    expect(supportedContentPatch(palast, ai('2027-01-08', '19:30', evening), page, source)).toEqual(
      {},
    );
    expect(eventAccessibilityPromptExcerpt(palast, page, source)).toBe(heading + '\n' + evening);
    expect(
      eventAccessibilityPromptExcerpt(
        { ...palast, start_date: '2027-01-19T18:30:00Z' },
        page,
        source,
      ),
    ).toBeUndefined();
    expect(accessibilityEvidenceVerdict('audio-description', [{ quote: heading }], page).ok).toBe(
      false,
    ); // default venue guard unchanged
  });

  it('rejects missing date/time, non-occurrence quotes and other attributes in the same array', () => {
    const all = [
      'wheelchair-accessible',
      'ramp-access',
      'elevator-access',
      'accessible-restroom',
      'gender-neutral-restroom',
      'accessible-parking',
      'accessible-seating',
      'wide-doorways',
      'quiet-space',
      'relaxed-performance',
      'companion-ticket',
      'sign-language-interpreted',
      'audio-description',
      'captioning',
      'braille-menu',
      'hearing-loop',
      'service-animals-welcome',
    ];
    expect(
      eventAccessibilityEvidence(palast, ai('2027-01-08', '19:30', evening, all), page, source),
    ).toMatchObject({ kept: ['audio-description'], reviewOnly: [{ slug: 'audio-description' }] });
    expect(
      eventAccessibilityEvidence(
        palast,
        { ...ai('2027-01-08', '19:30', evening), extracted_date: null },
        page,
        source,
      ).kept,
    ).toEqual([]);
    expect(
      eventAccessibilityEvidence(
        palast,
        { ...ai('2027-01-08', '19:30', evening), extracted_start_time: null },
        page,
        source,
      ).kept,
    ).toEqual([]);
    expect(
      eventAccessibilityEvidence(palast, ai('2027-01-08', '19:30', heading), page, source).kept,
    ).toEqual([]);
    expect(
      eventAccessibilityEvidence(
        palast,
        {
          ...ai('2027-01-08', '19:30', evening),
          field_evidence: { accessibility_attributes: evening },
        },
        page,
        source,
      ).kept,
    ).toEqual([]);
    expect(
      eventAccessibilityEvidence(
        palast,
        ai('2027-01-08', '19:30', evening, ['audio-description', 'captioning']),
        page,
        source,
      ),
    ).toMatchObject({ kept: ['audio-description'], refused: [{ slug: 'captioning' }] });
  });

  const official = 'https://organizer.example.org/show';
  const generic = {
    ...palast,
    title: 'Queer Arts Night',
    website: official,
    field_provenance: {
      website: { source: 'primary_programme_and_publisher_identity:v1', source_url: official },
    },
  };
  it('requires verified primary organizer identity and a positive exact title/date/show-time clause for each sensitive slug', () => {
    for (const [slug, feature] of [
      ['captioning', 'captions'],
      ['sign-language-interpreted', 'sign language interpretation'],
      ['relaxed-performance', 'relaxed performance'],
      ['audio-description', 'audio description'],
    ]) {
      const quote = `Queer Arts Night on 8 January 2027 at 7:30 PM with ${feature}.`;
      const proposed = {
        confidence: 0.95,
        extracted_date: '2027-01-08',
        extracted_start_time: '19:30',
        accessibility_attributes: [slug],
        field_evidence: { [`accessibility_attributes.${slug}`]: quote },
      };
      expect(eventAccessibilityEvidence(generic, proposed, quote, official)).toMatchObject({
        kept: [slug],
        reviewOnly: [{ slug, quote }],
      });
      expect(supportedContentPatch(generic, proposed, quote, official)).toEqual({});
      expect(
        eventAccessibilityEvidence({ ...generic, field_provenance: {} }, proposed, quote, official)
          .kept,
      ).toEqual([]);
      expect(
        eventAccessibilityEvidence(
          generic,
          proposed,
          quote,
          'https://directory.example.org/listing',
        ).kept,
      ).toEqual([]);
      expect(
        eventAccessibilityEvidence(
          generic,
          {
            ...proposed,
            field_evidence: { [`accessibility_attributes.${slug}`]: quote + ' Not available.' },
          },
          quote + ' Not available.',
          official,
        ).kept,
      ).toEqual([]);
    }
    for (const quote of [
      'Audio description is offered at the venue. Queer Arts Night on 8 January 2027 at 19:30.',
      'Queer Arts Night on 8 January 2027 at 19:30 with audio description not available.',
      'Queer Arts Night on 8–9 January 2027 at 19:30 with audio description.',
      'Queer Arts Night on 8 January 2027 at 19:30 or 21:30 with audio description.',
      'Queer Arts Night on 08/01/2027 at 19:30 with audio description.',
    ]) {
      const proposed = {
        confidence: 0.95,
        extracted_date: '2027-01-08',
        extracted_start_time: '19:30',
        accessibility_attributes: ['audio-description'],
        field_evidence: { 'accessibility_attributes.audio-description': quote },
      };
      expect(eventAccessibilityEvidence(generic, proposed, quote, official).kept).toEqual([]);
    }
  });

  it('uses venue local date/time, explicit minute precision, and never guesses across timezone/date-only/DST ambiguity', () => {
    const local = {
      ...generic,
      start_date: '2027-01-07T23:30:00Z',
      field_provenance: { ...generic.field_provenance, start_date: { precision: 'minute' } },
    };
    const quote = 'Queer Arts Night on 8. Januar 2027 at 00:30 with audio description.';
    const proposed = {
      confidence: 0.95,
      extracted_date: '2027-01-08',
      extracted_start_time: '00:30',
      accessibility_attributes: ['audio-description'],
      field_evidence: { 'accessibility_attributes.audio-description': quote },
    };
    expect(eventAccessibilityOccurrence(local)).toEqual({
      date: '2027-01-08',
      time: '00:30',
      timezone: 'Europe/Berlin',
    });
    expect(eventAccessibilityEvidence(local, proposed, quote, official)).toMatchObject({
      kept: ['audio-description'],
      reviewOnly: [{ slug: 'audio-description' }],
    });
    expect(supportedContentPatch(local, proposed, quote, official)).toEqual({});
    expect(
      eventAccessibilityEvidence(
        local,
        { ...proposed, extracted_date: '2027-01-07' },
        quote,
        official,
      ).kept,
    ).toEqual([]);
    for (const candidate of [
      { ...local, timezone: null },
      { ...local, timezone: 'Europe/Unknown' },
      { ...local, date_status: 'projected' },
      {
        ...local,
        field_provenance: { ...local.field_provenance, start_date: { precision: 'day' } },
      },
      {
        ...local,
        field_provenance: {
          ...local.field_provenance,
          start_date: { precision: 'minute', time_status: 'unconfirmed' },
        },
      },
      { ...generic, start_date: '2027-01-08T00:00:00Z' },
      { ...local, start_date: '2027-10-31T00:30:00Z' },
      { ...local, is_recurring: true },
      { ...local, schedule: { kind: 'recurrence' } },
      { ...local, end_date: '2027-01-10T00:00:00Z' },
    ])
      expect(eventAccessibilityOccurrence(candidate)).toBeNull();
    expect(eventAccessibilityOccurrence({ ...local, start_date: '2027-01-08T00:00:00Z' })).toEqual({
      date: '2027-01-08',
      time: '01:00',
      timezone: 'Europe/Berlin',
    });
  });

  it('holds occurrence-specific evidence for review while preserving a separately grounded mobility claim', () => {
    const mobility = 'The entrance has a wheelchair-accessible ramp.';
    const proposed = ai('2027-01-08', '19:30', evening, [
      'audio-description',
      'wheelchair-accessible',
    ]);
    const combined = {
      ...proposed,
      field_evidence: {
        ...proposed.field_evidence,
        'accessibility_attributes.wheelchair-accessible': mobility,
      },
    };
    expect(
      eventAccessibilityEvidence(palast, combined, page + ' ' + mobility, source),
    ).toMatchObject({
      kept: ['audio-description', 'wheelchair-accessible'],
      reviewOnly: [{ slug: 'audio-description', quote: evening, feature_quote: heading }],
    });
    expect(supportedContentPatch(palast, combined, page + ' ' + mobility, source)).toEqual({
      accessibility_attributes: ['wheelchair-accessible'],
    });
  });

  it('retains legacy supported mobility evidence without requiring an occurrence or organizer receipt', () => {
    const quote = 'The entrance has a wheelchair-accessible ramp.';
    const proposed = {
      confidence: 0.95,
      accessibility_attributes: [
        'wheelchair-accessible',
        'ramp-access',
        'audio-description',
        'elevator-access',
      ],
      field_evidence: { accessibility_attributes: quote },
    };
    expect(supportedContentPatch(ev, proposed, quote)).toEqual({
      accessibility_attributes: ['wheelchair-accessible', 'ramp-access'],
    });
  });
});
