import { describe, expect, it } from 'vitest';
import { venueContentType } from '@/config/contentTypes/venue';
import { validateVenue } from '@/utils/contentValidation';

describe('closed venues in the CMS', () => {
  it('offers no public link for a confirmed closure', () => {
    expect(venueContentType.publicPath?.({ slug: 'a', closure_status: 'open' })).toBe('/venues/a');
    expect(
      venueContentType.publicPath?.({ slug: 'a', closure_status: 'permanently_closed' }),
    ).toBeNull();
  });

  it('requires a date and its precision together, in order', () => {
    const fields = (d: Record<string, unknown>) =>
      validateVenue({ name: 'T&M', ...d }).errors.map((e) => e.field);
    expect(fields({ closed_on: '2013-02-23' })).toContain('closed_on_precision');
    expect(fields({ opened_on_precision: 'year' })).toContain('opened_on');
    expect(
      fields({
        opened_on: '2013-01-01',
        opened_on_precision: 'year',
        closed_on: '1987-01-01',
        closed_on_precision: 'year',
      }),
    ).toContain('closed_on');
    expect(fields({ closed_on: '2013-02-23', closed_on_precision: 'day' })).toEqual([]);
  });
});
