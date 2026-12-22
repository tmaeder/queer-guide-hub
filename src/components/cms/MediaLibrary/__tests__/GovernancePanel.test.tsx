/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { GovernancePanel } from '../GovernancePanel';
import type { MediaDetailData } from '../types';

const { addTag } = vi.hoisted(() => ({ addTag: vi.fn() }));

vi.mock('@/hooks/useMediaMutations', () => ({
  useMediaMutations: () => ({ addTag: { mutate: addTag, isPending: false } }),
}));

vi.mock('@/hooks/useTagAliasSearch', () => ({
  useTagAliasSearch: (query: string) => ({
    hits: query === 'NB' ? [{ id: 'tag', name: 'Non-binary', slug: 'non-binary' }] : [],
  }),
}));

it('assigns the canonical glossary tag from an alias and links existing tags to the glossary', () => {
  const detail = {
    id: 'photo',
    source_type: 'image_asset',
    access_level: 'internal',
    brand_category: 'photography',
    tags: ['community'],
  } as MediaDetailData;

  render(
    <MemoryRouter>
      <GovernancePanel detail={detail} />
    </MemoryRouter>,
  );

  expect(screen.getByRole('link', { name: 'community' }).getAttribute('href')).toBe('/tags/community');
  fireEvent.change(screen.getByRole('textbox', { name: 'Search glossary tags' }), {
    target: { value: 'NB' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Non-binary' }));

  expect(addTag).toHaveBeenCalledWith({ item: detail, slug: 'non-binary' }, expect.any(Object));
});
