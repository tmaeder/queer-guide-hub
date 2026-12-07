import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { KinkCategoryVisibility } from '@/lib/kinks/types';

const mutateAsync = vi.fn();
let saved = new Map<string, KinkCategoryVisibility>();

vi.mock('@/hooks/useKinkVisibility', () => ({
  useMyKinkVisibility: () => ({ data: saved }),
  useSetKinkVisibility: () => ({ mutateAsync, isPending: false }),
}));
vi.mock('@/hooks/useKinkShare', () => ({
  useMyKinkShareLinks: () => ({ data: [] }),
  useCreateKinkShareLink: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevokeKinkShareLink: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useKinkTaxonomy', () => ({
  useKinkTaxonomy: () => ({
    data: {
      categories: [
        { id: 'a', slug: 'a', label: 'Cat A', label_i18n: {} },
        { id: 'b', slug: 'b', label: 'Cat B', label_i18n: {} },
      ],
    },
  }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'en' }, t: (k: string, d?: string) => d ?? k }),
}));

import { KinkShareManager } from '../KinkShareManager';

describe('KinkShareManager', () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue(undefined);
    saved = new Map([['a', { category_id: 'a', tier: 'matches', include_in_share: true }]]);
  });

  it('lists each category with its share-link choice', () => {
    render(<KinkShareManager />);
    expect(screen.getByRole('checkbox', { name: 'Cat A' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Cat B' })).not.toBeChecked();
  });

  it('saves include_in_share for that category and keeps its tier', () => {
    render(<KinkShareManager />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cat A' }));
    expect(mutateAsync).toHaveBeenCalledWith([
      { category_id: 'a', tier: 'matches', include_in_share: false },
    ]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cat B' }));
    expect(mutateAsync).toHaveBeenLastCalledWith([
      { category_id: 'b', tier: 'private', include_in_share: true },
    ]);
  });
});
