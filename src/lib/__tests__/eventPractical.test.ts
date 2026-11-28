import { describe, expect, it } from 'vitest';
import { descriptionMentionsPrice, sameLink } from '@/lib/eventPractical';

describe('sameLink', () => {
  it('treats protocol, www, trailing slash, query and fragment as the same page', () => {
    expect(sameLink('https://www.midsumma.org.au/', 'http://midsumma.org.au')).toBe(true);
    expect(sameLink('https://midsumma.org.au/?utm=x#top', 'https://midsumma.org.au')).toBe(true);
  });
  it('keeps different pages apart', () => {
    expect(sameLink('https://midsumma.org.au/tickets', 'https://midsumma.org.au/')).toBe(false);
    expect(sameLink('https://a.example', null)).toBe(false);
    expect(sameLink(null, null)).toBe(false);
  });
});

describe('descriptionMentionsPrice', () => {
  it('finds a quoted price', () => {
    expect(descriptionMentionsPrice('Entry $25 at the door, $20 presale.')).toBe(true);
    expect(descriptionMentionsPrice('Tickets 15 EUR')).toBe(true);
    expect(descriptionMentionsPrice('Admission is free before 10pm.')).toBe(true);
  });
  it('does not invent one', () => {
    expect(descriptionMentionsPrice('A night of dancing in Collingwood, 9pm–3am.')).toBe(false);
    expect(descriptionMentionsPrice(null)).toBe(false);
  });
});
