/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { ContentTypeSelect, manageableContentTypes } from '../ContentTypeSelect';
import { contentTypeRegistry } from '@/config/contentTypes';
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ effectiveRole: 'admin' }),
}));
function Location() {
  return <output>{useLocation().pathname}</output>;
}
describe('content type navigation', () => {
  it('offers every registered type to admins', () => {
    expect(
      manageableContentTypes('admin')
        .map((config) => config.id)
        .sort(),
    ).toEqual(Object.keys(contentTypeRegistry).sort());
  });
  it('excludes restricted tables for lower roles', () => {
    const moderator = manageableContentTypes('moderator').map((config) => config.id);
    expect(moderator).toContain('competition_editions');
    expect(moderator).not.toContain('cultural_nodes');
    expect(moderator).not.toContain('news_sources');
    expect(
      manageableContentTypes('editor').some((config) => config.id === 'competition_editions'),
    ).toBe(false);
    expect(manageableContentTypes('none')).toEqual([]);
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
