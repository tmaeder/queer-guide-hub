import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import AdminMarketing from '../AdminMarketing';

describe('AdminMarketing hub', () => {
  it('links every marketing tool to the page that runs it', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/admin/marketing']}>
        <AdminMarketing />
      </MemoryRouter>,
    );
    const href = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href(/^Print flyers/)).toBe('/admin/content/redirects?open=flyer');
    expect(href(/^Tracked link/)).toBe('/admin/content/redirects?open=link');
    expect(href(/^Link analytics/)).toBe('/admin/content/redirects?open=analytics');
    expect(href(/^QR codes/)).toBe('/admin/content/redirects');
    expect(href(/^Email/)).toBe('/admin/email');
    expect(href(/^Affiliate/)).toBe('/admin/affiliate');
    expect(href(/^SEO & sharing/)).toBe('/admin/design?tab=seo');
    expect(href(/^Site analytics/)).toBe('/admin/analytics');
    expect(container.querySelectorAll('section a')).toHaveLength(8);
  });
});
