/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';

const departmentCounts = vi.fn();
let loadingPhotos = false;

vi.mock('@/hooks/useMarketplaceQueries', () => ({
  useMarketplaceDepartmentCounts: () => departmentCounts(),
  useDepartmentPhotos: () => ({ data: {}, loading: loadingPhotos }),
}));
vi.mock('@/hooks/useAdultContent', () => ({
  useAdultAcknowledgement: () => ({ acknowledged: false }),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

import { MarketplaceLineIndex } from '../MarketplaceLineIndex';

beforeEach(() => {
  departmentCounts.mockReset();
  loadingPhotos = false;
});

describe('MarketplaceLineIndex', () => {
  it('exposes its independent aggregate loading state', () => {
    departmentCounts.mockReturnValue({ data: [], loading: true });
    const { rerender } = render(<MarketplaceLineIndex />);

    expect(screen.getByRole('region', { name: 'Departments' })).toHaveAttribute(
      'aria-busy',
      'true',
    );

    departmentCounts.mockReturnValue({
      data: [{ slug: 'apparel', count: 42 }],
      loading: false,
    });
    loadingPhotos = true;
    rerender(<MarketplaceLineIndex />);
    expect(screen.getByRole('region', { name: 'Departments' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    loadingPhotos = false;
    rerender(<MarketplaceLineIndex />);

    expect(screen.getByRole('region', { name: 'Departments' })).toHaveAttribute(
      'aria-busy',
      'false',
    );
    expect(screen.getByText('42 listings')).toBeInTheDocument();
  });
});
