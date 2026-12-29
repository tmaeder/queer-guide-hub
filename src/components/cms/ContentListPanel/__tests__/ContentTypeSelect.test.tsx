/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { ContentTypeSelect } from '../ContentTypeSelect';
import { adminNavSections } from '@/config/adminNavigation';
import type { EffectiveRole } from '@/config/adminRoles';
const state = vi.hoisted(() => ({ role: 'admin' as EffectiveRole }));
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ effectiveRole: state.role }),
}));
function Location() {
  return <output>{useLocation().pathname}</output>;
}
const optionValues = () =>
  screen
    .getAllByRole('option')
    .map((option) => option.getAttribute('value'))
    .filter(Boolean);
describe('content type navigation', () => {
  beforeEach(() => {
    state.role = 'admin';
  });
  it('keeps grouped destinations available in the type selector', () => {
    render(
      <MemoryRouter>
        <ContentTypeSelect />
      </MemoryRouter>,
    );
    expect(optionValues().sort()).toEqual(
      adminNavSections
        .flatMap((s) => s.items)
        .filter((i) => i.route.startsWith('/admin/content/'))
        .map((i) => i.route.split('/').pop())
        .concat([
          'countries',
          'cities',
          'queer_villages',
          'marketplace_brands',
          'hotels',
          'redirects',
        ])
        .sort(),
    );
  });
  it('keeps the current taxonomy selected on direct links', () => {
    render(
      <MemoryRouter>
        <ContentTypeSelect contentTypeId="event_types" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('combobox')).toHaveValue('event_types');
    expect(optionValues()).not.toContain('event_services');
  });
  it('excludes restricted tables for lower roles', () => {
    state.role = 'moderator';
    const { rerender } = render(
      <MemoryRouter>
        <ContentTypeSelect />
      </MemoryRouter>,
    );
    expect(optionValues()).toContain('competition_editions');
    expect(optionValues()).not.toContain('cultural_nodes');
    expect(optionValues()).not.toContain('news_sources');
    state.role = 'editor';
    rerender(
      <MemoryRouter>
        <ContentTypeSelect />
      </MemoryRouter>,
    );
    expect(optionValues()).not.toContain('competition_editions');
    state.role = 'none';
    rerender(
      <MemoryRouter>
        <ContentTypeSelect />
      </MemoryRouter>,
    );
    expect(optionValues()).toEqual([]);
  });
  it('navigates to a type without retaining the previous record edit link', () => {
    render(
      <MemoryRouter initialEntries={['/admin/content/news_articles?edit=previous']}>
        <ContentTypeSelect contentTypeId="news_articles" />
        <Location />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Content type' }), {
      target: { value: 'cultural_nodes' },
    });
    expect(screen.getByRole('status').textContent).toBe('/admin/content/cultural_nodes');
  });
});
