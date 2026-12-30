/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import type { UnifiedMediaItem } from '../types';
vi.mock('@/hooks/useSignedMediaUrl', () => ({
  useSignedMediaUrl: () => ({ url: 'https://img.queer.guide/private/signed', isLoading: false }),
}));
afterEach(cleanup);
import { MediaGrid } from '../MediaGrid';

describe('MediaGrid', () => {
  it('renders loading', () => {
    const { container } = render(
      <MemoryRouter>
        <MediaGrid
          loading
          items={[]}
          viewMode="grid"
          bulkMode={false}
          selectedItems={new Set()}
          onToggleSelect={vi.fn()}
          onStar={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });
  it('renders empty list', () => {
    const { container } = render(
      <MemoryRouter>
        <MediaGrid
          loading={false}
          items={[]}
          viewMode="list"
          bulkMode={false}
          selectedItems={new Set()}
          onToggleSelect={vi.fn()}
          onStar={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });
});

it('shows private DAM thumbnails only through signed delivery', () => {
  const item = {
    id: 'private-image',
    display_name: 'Private fixture',
    source_type: 'cms_media',
    access_level: 'internal',
    storage_path: 'internal/photo.webp',
    bucket_name: 'dam-private',
    mime_type: 'image/webp',
    file_size: 120,
    url: null,
    thumbnail_url: null,
  } as UnifiedMediaItem;
  render(
    <MemoryRouter>
      <MediaGrid
        loading={false}
        items={[item]}
        viewMode="grid"
        bulkMode={false}
        selectedItems={new Set()}
        onToggleSelect={vi.fn()}
        onStar={vi.fn()}
      />
    </MemoryRouter>,
  );
  const thumbnail = screen.getByRole('presentation');
  expect(thumbnail).toHaveClass('object-contain', 'h-auto');
  expect(thumbnail.parentElement).not.toContainElement(
    screen.getByRole('button', { name: 'Star this asset' }),
  );
  expect(thumbnail).toHaveAttribute('src', 'https://img.queer.guide/private/signed');
});
