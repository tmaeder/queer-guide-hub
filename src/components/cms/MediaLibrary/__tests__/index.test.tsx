/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const { useUnifiedMedia } = vi.hoisted(() => ({ useUnifiedMedia: vi.fn(() => ({})) }));

vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: true, canManageContent: () => true }),
}));
vi.mock('@/hooks/useUnifiedMedia', () => ({
  useUnifiedMedia,
  PAGE_SIZE: 50,
}));
vi.mock('@/hooks/useMediaMutations', () => ({
  useMediaMutations: () => ({ bulkDelete: vi.fn(), bulkOptimize: vi.fn(), isPending: false }),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: vi.fn().mockResolvedValue({ data: null, error: null }) } },
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../MediaToolbar', () => ({ MediaToolbar: () => null }));
vi.mock('../MediaGrid', () => ({ MediaGrid: () => null }));
vi.mock('../StorageBreakdown', () => ({ StorageBreakdown: () => null }));
vi.mock('../DuplicateFinderPanel', () => ({ DuplicateFinderPanel: () => null }));
vi.mock('../MediaUploadZone', () => ({ MediaUploadZone: () => null }));
vi.mock('../QuickShareMediaFolder', () => ({ QuickShareMediaFolder: () => null }));

import { MediaLibrary } from '../index';

describe('MediaLibrary', () => {
  it('renders', () => {
    // MemoryRouter: the page now emits AdminArchetypeHeader, which DERIVES its
    // route line from useLocation() rather than taking it as a prop — that is
    // what stops the line drifting from the frame the page renders in. The
    // cost is that the component needs routing context, which it always has in
    // the app and did not have here.
    const { container } = render(
      <MemoryRouter>
        <MediaLibrary />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });
  it('distinguishes failed requests from an empty library and offers retry', () => {
    const refetch = vi.fn();
    useUnifiedMedia.mockReturnValue({ isError: true, refetch });
    const view = render(
      <MemoryRouter>
        <MediaLibrary />
      </MemoryRouter>,
    );
    expect(view.getByRole('alert')).toHaveTextContent('Could not load media');
    expect(view.queryByText('0 items')).toBeNull();
    fireEvent.click(view.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
    useUnifiedMedia.mockReturnValue({});
  });

  it('opens the glossary tag as a media filter', () => {
    render(
      <MemoryRouter initialEntries={['/admin/media?tag=non-binary&tag=community']}>
        <MediaLibrary />
      </MemoryRouter>,
    );

    expect(useUnifiedMedia).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tagFilter: ['non-binary', 'community'],
      }),
    );
  });
});
