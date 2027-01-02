/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import '@/i18n';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/utils/safeDisplay', () => ({ safeText: (s: string) => s }));

import { StoryCard } from '../StoryCard';

const story = {
  id: 's1',
  slug: 'pride-2026',
  title: 'Pride 2026 highlights',
  article_count: 7,
  last_updated_at: new Date(Date.now() - 60_000).toISOString(),
} as never;

describe('StoryCard', () => {
  it('renders title + article count + relative timestamp + link', () => {
    render(<StoryCard story={story} />);
    expect(screen.getByText('Pride 2026 highlights')).toBeInTheDocument();
    expect(screen.getByText(/Articles: 7/)).toBeInTheDocument();
    expect(screen.getByText(/Updated.*ago/)).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/news/story/pride-2026');
  });

  it('cleans collection previews without showing credits or raw markup', () => {
    render(
      <StoryCard
        story={story}
        hero={{ excerpt: '(Photo: Alex) <p>Original &amp; true.</p>' } as never}
      />,
    );
    expect(screen.getByText('Original & true.')).toBeInTheDocument();
    expect(screen.queryByText(/Photo:/)).toBeNull();
  });

  it('uses hero image when provided', () => {
    // Image has role="presentation" (decorative — story title carries semantics).
    const { container } = render(
      <StoryCard
        story={story}
        hero={{ image_url: 'https://img.queer.guide/images/hero.jpg', excerpt: 'lead' } as never}
      />,
    );
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toContain('https://img.queer.guide/images/hero.jpg');
    expect(screen.getByText('lead')).toBeInTheDocument();
  });

  it('keeps the story readable without artwork when its photo fails', () => {
    const { container } = render(
      <StoryCard
        story={story}
        hero={{ image_url: 'https://img.queer.guide/images/broken.jpg' } as never}
      />,
    );
    const img = container.querySelector('img')!;
    fireEvent.error(img);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Pride 2026 highlights')).toBeVisible();
  });
  it('uses the pull-through mirror while the registered asset loads', () => {
    const hero = { image_url: 'https://images.pexels.com/a.jpg' } as never;
    const { container, rerender } = render(<StoryCard story={story} hero={hero} />);
    const mirroredImage = container.querySelector('img')!;
    expect(new URL(mirroredImage.src).origin).toBe('https://img.queer.guide');
    expect(mirroredImage.src).toContain('/r/');
    expect(mirroredImage.src).not.toContain('https://images.pexels.com');
    rerender(
      <StoryCard
        story={story}
        hero={hero}
        imageAsset={{
          id: 'a',
          url: 'https://images.pexels.com/a.jpg',
          optimized_url: 'https://img.queer.guide/images/a.jpg',
          thumbnail_url: null,
          optimization_status: 'optimized',
        }}
      />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toContain(
      'https://img.queer.guide/images/a.jpg',
    );
  });
});
