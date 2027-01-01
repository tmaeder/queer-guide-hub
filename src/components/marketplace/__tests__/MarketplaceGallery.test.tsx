import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { MarketplaceGallery } from '../MarketplaceGallery';

vi.mock('@/hooks/useListingImages', () => ({
  useListingImages: () => ({
    images: [
      {
        full: 'https://img.queer.guide/front.png',
        thumb: 'https://img.queer.guide/front.png',
        alt: 'Front',
      },
      {
        full: 'https://img.queer.guide/back.png',
        thumb: 'https://img.queer.guide/back.png',
        alt: 'Back',
      },
    ],
  }),
}));

describe('MarketplaceGallery', () => {
  it('waits for hero decoding before warming resized adjacent photos at low priority', async () => {
    const requested: HTMLImageElement[] = [];
    const nativeImage = window.Image;
    const constructor = vi.spyOn(window, 'Image').mockImplementation(function () {
      const image = new nativeImage();
      requested.push(image);
      return image;
    });
    try {
      render(<MarketplaceGallery listingId="listing" images={[]} title="Shirt" />);
      expect(requested).toHaveLength(0);
      const hero = screen.getByAltText('Front');
      Object.defineProperties(hero, {
        complete: { value: true },
        naturalWidth: { value: 800 },
        decode: { value: vi.fn().mockResolvedValue(undefined) },
      });
      fireEvent.load(hero);
      await waitFor(() => expect(requested).toHaveLength(1));
      expect(requested[0].fetchPriority).toBe('low');
      expect(requested[0].srcset).toContain('width=800');
      expect(requested[0].srcset).toContain('back.png');
    } finally {
      constructor.mockRestore();
    }
  });
  it('requests responsive hero and small lazy thumbnails instead of every full original', () => {
    render(<MarketplaceGallery listingId="listing" images={[]} title="Shirt" />);
    const hero = screen.getByAltText('Front');
    expect(hero.getAttribute('srcset')).toContain('width=800');
    expect(hero).toHaveAttribute('fetchpriority', 'high');
    const thumb = screen.getByRole('button', { name: 'Show image 2 of 2' }).querySelector('img')!;
    expect(thumb.getAttribute('srcset')).toContain('width=80');
    expect(thumb).toHaveAttribute('loading', 'lazy');
    expect(thumb.getAttribute('sizes')).toContain('64px');
  });

  it('keeps keyboard navigation and selection when switching photos', () => {
    render(<MarketplaceGallery listingId="listing" images={[]} title="Shirt" />);
    const first = screen.getByRole('button', { name: 'Show image 1 of 2' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByAltText('Back')).toBeInTheDocument();
    const second = screen.getByRole('button', { name: 'Show image 2 of 2' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(second, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
    expect(screen.getByAltText('Front')).toBeInTheDocument();
  });

  it('retries a failed transformation and preserves main photo when a thumbnail fails', () => {
    render(<MarketplaceGallery listingId="listing" images={[]} title="Shirt" />);
    const thumb = screen.getByRole('button', { name: 'Show image 1 of 2' }).querySelector('img')!;
    fireEvent.error(thumb);
    expect(thumb).not.toHaveAttribute('srcset');
    fireEvent.error(thumb);
    expect(screen.getByAltText('Front')).toBeInTheDocument();
    const hero = screen.getByAltText('Front');
    fireEvent.error(hero);
    expect(hero).not.toHaveAttribute('srcset');
    fireEvent.error(hero);
    expect(screen.getByRole('img', { name: 'No image for Shirt' })).toBeInTheDocument();
  });
});
