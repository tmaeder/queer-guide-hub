import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import {
  HUB_META,
  marketplaceBrandDescription,
  marketplaceDepartmentLink,
  MARKETPLACE_DEPARTMENT_META,
} from '../seoMeta';
import { STATIC_ROUTE_META } from '../../../functions/_lib/routeMeta';
import { useMeta } from '@/hooks/useMeta';

describe('shared search metadata', () => {
  it.each(Object.entries(HUB_META))(
    '%s keeps edge metadata after client rendering',
    (path, meta) => {
      renderHook(() => useMeta({ ...meta, canonicalPath: path }), {
        wrapper: ({ children }) => <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>,
      });
      expect(document.title).toBe(STATIC_ROUTE_META[path].title);
      expect(document.querySelector('meta[name="description"]')).toHaveAttribute(
        'content',
        STATIC_ROUTE_META[path].description,
      );
    },
  );

  it('uses actual maker prose, decoded and stripped of markup', () => {
    expect(
      marketplaceBrandDescription('Jay Bell', '<p>Jay Bell writes romance &amp; adventure.</p>', 6),
    ).toBe('Jay Bell writes romance & adventure.');
  });

  it('falls back to the listing count without inventing ownership claims', () => {
    expect(marketplaceBrandDescription('Maker', null, 6)).toBe(
      '6 products from Maker in the Queer Guide marketplace.',
    );
    expect(marketplaceBrandDescription('Maker', '  ', 0)).toBe(
      'Products from Maker in the Queer Guide marketplace.',
    );
  });

  it('bounds long descriptions and keeps whole words', () => {
    const story = 'Maker writes queer fiction. '.repeat(20);
    const description = marketplaceBrandDescription('Maker', story, 6);
    expect(description.length).toBeLessThanOrEqual(155);
    expect(description.endsWith('…')).toBe(true);
    expect(story.startsWith(description.slice(0, -1) + ' ')).toBe(true);
  });
});

describe('public marketplace department destinations', () => {
  it.each(Object.keys(MARKETPLACE_DEPARTMENT_META))('maps classified department to %s', (href) => {
    const department = href.split('/').at(-1)!;
    const link = marketplaceDepartmentLink(department);
    expect(link?.href).toBe(href);
    expect(link?.label).toBeTruthy();
  });

  it.each([
    null,
    undefined,
    '',
    'other',
    'products',
    'intimacy',
    'bdsm_fetish',
    'not-a-department',
  ])('omits unsupported public parent %s', (department) => {
    expect(marketplaceDepartmentLink(department)).toBeNull();
  });
});
