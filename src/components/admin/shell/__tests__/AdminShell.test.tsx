/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Routes, Route } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const viewport = vi.hoisted(() => ({ isMobile: false }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => viewport.isMobile }));
vi.mock('../AdminSidebar', () => ({
  AdminSidebar: () => (
    <nav data-testid="sidebar">
      <Link to="/admin/dashboard?queue=feedback">Feedback</Link>
    </nav>
  ),
}));
vi.mock('@/config/adminNavigation', () => ({
  adminNavSections: [],
  getBreadcrumbsForRoute: () => [{ label: 'Admin' }, { label: 'Dashboard' }],
  getRouteMinRole: () => 'editor',
}));
vi.mock('@/hooks/useGranularRoles', () => ({
  useGranularRoles: () => ({
    effectiveRole: 'admin',
    loading: false,
    can: () => true,
    canAccess: () => true,
    allowedContentTypes: ['*'],
  }),
}));
vi.mock('@/components/cms/editor/CMSEditorLayout', () => ({
  CMSEditorLayout: () => <div data-testid="editor" />,
}));

import { AdminShell } from '../AdminShell';

describe('AdminShell', () => {
  beforeEach(() => {
    viewport.isMobile = false;
  });
  it('renders sidebar + outlet content', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Routes>
            <Route path="/admin/*" element={<AdminShell />}>
              <Route path="dashboard" element={<div>page content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('sidebar')).toBeInTheDocument();
    expect(screen.getByText('page content')).toBeInTheDocument();
  });
  it('closes mobile navigation after a query-only destination change', async () => {
    viewport.isMobile = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Routes>
            <Route path="/admin/*" element={<AdminShell />}>
              <Route path="dashboard" element={<div>page content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open admin navigation' }));
    const navigation = screen.getByRole('dialog', { name: 'Admin navigation' });
    expect(navigation).toBeVisible();
    fireEvent.click(within(navigation).getByRole('link', { name: 'Feedback' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Admin navigation' })).not.toBeInTheDocument(),
    );
    expect(screen.getByText('page content')).toBeVisible();
  });
});
