/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { adminNavSections } from '@/config/adminNavigation';
import { AdminBullet, AdminTitleBullet } from '../AdminBullet';

describe('admin colors', () => {
  it('gives every menu destination and its title the same decorative track', () => {
    for (const section of adminNavSections) {
      for (const item of section.items) {
        const view = render(
          <MemoryRouter initialEntries={[item.route]}>
            <AdminBullet item={item} section={section} size={28} />
            <AdminTitleBullet />
          </MemoryRouter>,
        );
        const marks = view.container.querySelectorAll('.transit-marker[aria-hidden="true"]');
        expect(marks, item.route).toHaveLength(2);
        const track = marks[0].className.match(/bg-track-(blue|green|pink|yellow)/)?.[0];
        expect(track, item.route).toBeTruthy();
        expect(marks[1]).toHaveClass(track!);
        if (
          ['/admin/content/retreats', '/admin/news-sources', '/admin/news-authors'].includes(
            item.route,
          )
        )
          expect(track).toBe('bg-track-blue');
        view.unmount();
      }
    }
  });
});
