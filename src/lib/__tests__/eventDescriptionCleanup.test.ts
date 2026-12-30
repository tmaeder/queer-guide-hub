import { describe, expect, it } from 'vitest';
import {
  cleanEventDescription,
  eventDescriptionIssues,
  validateEventDescriptionEdit,
  hasEventEditionConflict,
} from '../../../supabase/functions/_shared/event-description';

describe('event description cleanup', () => {
  it.each([
    [
      '<p>Doors 20:00. €12. 18+.</p><p>No step-free entrance.</p>',
      'Doors 20:00. €12. 18+.\n\nNo step-free entrance.',
    ],
    ['First.\\n\\nSecond. Read more', 'First.\n\nSecond.'],
    ['A party in Barcelona.Read more', 'A party in Barcelona.'],
    ['&lt;p&gt;Drag &amp;amp; DJs&lt;/p&gt;', 'Drag & DJs'],
    [
      'A space of 150 m&sup2; with a volume of 400 m&sup3;.',
      'A space of 150 m² with a volume of 400 m³.',
    ],
    ['Share on Facebook\n\nMeet at 19:30.\n\nCookie preferences', 'Meet at 19:30.'],
    ['She said, “Read more about our performers.”', 'She said, “Read more about our performers.”'],
    ['Age < 18 requires a guardian. Love <3.', 'Age < 18 requires a guardian. Love <3.'],
    ['Tickets\\n€10\\n€10', 'Tickets\n€10\n€10'],
    ['Read more', ''],
    ['[Tickets](https://example.org/events/42)', 'Tickets (https://example.org/events/42)'],
    [
      '<a href="https://example.org/tickets?event=42&amp;lang=en">Tickets</a>',
      'Tickets (https://example.org/tickets?event=42&lang=en)',
    ],
    ['<a href="mailto:box@example.org">Contact us</a>', 'Contact us (box@example.org)'],
    [
      '<div class="sharing"><a href="https://example.org/share">Share</a></div><p>Doors 20:00.</p>',
      'Doors 20:00.',
    ],
    ['************************ EVENT ************************ 1going Tweet', 'EVENT'],
    ['Brunch ** *** Friends welcome. 2going Tweet', 'Brunch Friends welcome.'],
  ])('preserves facts and normalizes %s', (raw, expected) => {
    expect(cleanEventDescription(raw)).toBe(expected);
    expect(cleanEventDescription(expected)).toBe(expected);
  });
  it('removes exact repeated prose paragraphs', () => {
    const text =
      'A welcoming community event with named performers, a specific programme and practical details. ';
    expect(cleanEventDescription(`${text}\n\n${text}`)).toBe(text.trim());
  });
  it('routes bilingual prose without discarding either version', () => {
    const text =
      '*English below*\\n\\nHerzlich willkommen! Unsere Bibliothek hat besondere Öffnungszeiten.\\n\\nWelcome to our library.';
    const clean = cleanEventDescription(text);
    expect(clean).toContain('Herzlich willkommen');
    expect(clean).toContain('Welcome to our library.');
    expect(eventDescriptionIssues(clean)).toEqual(
      expect.arrayContaining(['mixed_language', 'needs_english']),
    );
  });
  it('does not guess that a foreign proper name means non-English prose', () => {
    expect(eventDescriptionIssues('Join the party with DJ François at La Nuit in Zürich.')).toEqual(
      [],
    );
  });
  it('holds edition conflicts without changing the year', () => {
    expect(eventDescriptionIssues('The parade takes place in June 2026.', 'Pride 2027')).toContain(
      'edition_conflict',
    );
  });
  it.each([
    ['The event runs from March 31 to April 5, 2027.', 'Big Sky trip 2026-27', false],
    ['Launched in 2021, the festival has community programming.', 'Pride 2027', false],
    ['In 2016, the celebrations were added to the UNESCO heritage list.', 'Fallas 2027', false],
    ['The 2026 edition marked the 15th Christopher Street Day.', 'Linz Pride 2027', false],
    ['Since decriminalization in December 2022, Pride has grown.', 'Barbados Pride 2027', false],
    ['Founded in 2020, it will take place on June 28, 2026.', 'Pride 2027', true],
    ['The 2027 celebration runs on June 28, 2026.', 'Pride 2027', true],
    ['The 17th edition runs from 3 to 11 March 2026.', 'Festival 2027', true],
    ['Celebrate the 2025 Midsumma Pride Festival!', 'Midsumma Pride 2027', true],
  ])('checks edition context for %s', (text, title, conflict) => {
    expect(hasEventEditionConflict(text, title)).toBe(conflict);
  });
});

describe('English editorial validation', () => {
  const source = 'DJ Alex at 20:30. Tickets €15. 18+. No step-free entrance. info@example.org';
  const edit = (description: string) => ({ description, language: 'en', review: false });
  it('accepts an unchanged factual English description', () => {
    expect(validateEventDescriptionEdit(source, edit(source))).toEqual([]);
  });
  it('allows numeric details supported by the event title', () => {
    expect(validateEventDescriptionEdit(source, edit('Club 43: ' + source), 'Club 43')).toEqual([]);
    expect(validateEventDescriptionEdit(source, edit('Club 44: ' + source), 'Club 43')).toContain(
      'numeric_fact_changed',
    );
  });
  it('does not count HTML entity names as practical numeric facts', () => {
    expect(validateEventDescriptionEdit('A 150 m&sup2; space.', edit('A 150 m² space.'))).toEqual(
      [],
    );
  });
  it('still requires every original description number when a title is supplied', () => {
    expect(
      validateEventDescriptionEdit(source, edit(source.replace('€15', '€43')), 'Club 43'),
    ).toContain('numeric_fact_changed');
  });
  it.each([
    [source.replace('€15', '€20'), 'numeric_fact_changed'],
    [source.replace('18+.', ''), 'numeric_fact_changed'],
    [source.replace('info@example.org', ''), 'contact_removed'],
    [`<p>${source}</p>`, 'invalid_output'],
  ])('rejects unsafe output %s', (description, issue) => {
    expect(validateEventDescriptionEdit(source, edit(description))).toContain(issue);
  });
  it('holds failed or uncertain model responses', () => {
    expect(validateEventDescriptionEdit(source, null)).toContain('invalid_response');
    expect(validateEventDescriptionEdit(source, { ...edit(source), review: true })).toContain(
      'editorial_review',
    );
    expect(validateEventDescriptionEdit(source, { ...edit(source), language: 'de' })).toContain(
      'editorial_review',
    );
  });
  it('rejects model commentary about absent information', () => {
    expect(
      validateEventDescriptionEdit(
        source,
        edit(source + ' The event is located at an unspecified address.'),
      ),
    ).toContain('editorial_commentary');
    expect(
      validateEventDescriptionEdit(
        source,
        edit(source + ' Dates are not specified in the original text.'),
      ),
    ).toContain('editorial_commentary');
  });
});
