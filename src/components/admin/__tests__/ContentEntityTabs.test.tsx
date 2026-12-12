/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ContentEntityTabs } from '../ContentEntityTabs';

describe('ContentEntityTabs', () => {
  it('keeps companion pages reachable with a single current destination', () => {
    render(
      <MemoryRouter initialEntries={['/admin/content/events']}>
        <ContentEntityTabs type="events" />
      </MemoryRouter>,
    );
    const navigation = screen.getByRole('navigation', { name: 'Content sections' });
    const list = within(navigation).getByRole('link', { name: 'List' });
    const quality = within(navigation).getByRole('link', { name: 'Quality' });
    expect(list).toHaveAttribute('href', '/admin/content/events');
    expect(list).toHaveAttribute('aria-current', 'page');
    expect(within(navigation).getByRole('link', { name: 'Duplicates' })).toHaveAttribute('href');
    fireEvent.click(quality);
    expect(quality).toHaveAttribute('aria-current', 'page');
    expect(list).not.toHaveAttribute('aria-current');
    expect(navigation.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('omits navigation when no content type is selected', () => {
    render(
      <MemoryRouter>
        <ContentEntityTabs type={undefined} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
