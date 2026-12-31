import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { CardImage } from '../card';

// Inspect the actual compatibility wrapper's props without loading images.
vi.mock('../Image', () => ({
  Image: ({
    heightPx,
    src,
    alt,
    priority,
    children,
  }: {
    heightPx?: number;
    src?: string;
    alt: string;
    priority?: boolean;
    children?: ReactNode;
  }) => (
    <div
      data-testid="image"
      data-height={heightPx ?? 'intrinsic'}
      data-src={src}
      data-priority={priority}
      aria-label={alt}
    >
      {children}
    </div>
  ),
}));
vi.mock('../MotionCard', () => ({ MotionCard: () => null }));

const PHOTO = 'https://images.example/synthetic.jpg';

describe('CardImage height compatibility', () => {
  it('retains the explicit private trip preview height and controls', () => {
    render(
      <CardImage src={PHOTO} alt="Synthetic private trip" height={180} priority>
        <button>Actions</button>
      </CardImage>,
    );
    const card = screen.getByTestId('image');
    expect(card).toHaveAttribute('data-height', '180');
    expect(card).toHaveAttribute('data-src', PHOTO);
    expect(card).toHaveAttribute('data-priority', 'true');
    expect(card).toContainElement(screen.getByRole('button', { name: 'Actions' }));
  });

  it('keeps the existing 200px default and explicit height even with opt-in', () => {
    const { rerender } = render(<CardImage src={PHOTO} alt="Default" />);
    expect(screen.getByTestId('image')).toHaveAttribute('data-height', '200');
    rerender(<CardImage src={PHOTO} alt="Fixed" height={160} intrinsicPhoto />);
    expect(screen.getByTestId('image')).toHaveAttribute('data-height', '160');
  });

  it('allows only an explicit intrinsic opt-in without a fixed height, but reserves a fallback slot', () => {
    const { rerender } = render(<CardImage src={PHOTO} alt="Public catalogue" intrinsicPhoto />);
    expect(screen.getByTestId('image')).toHaveAttribute('data-height', 'intrinsic');
    rerender(<CardImage src={null} alt="Fallback" intrinsicPhoto />);
    expect(screen.getByTestId('image')).toHaveAttribute('data-height', '200');
    rerender(<CardImage src="" alt="Fallback" height={140} intrinsicPhoto />);
    expect(screen.getByTestId('image')).toHaveAttribute('data-height', '140');
  });
});

it('keeps original Knowledge personality grid selectors and isolates the new portrait sizing', () => {
  const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
  const originalRule = css.match(
    /\.knowledge-personality-overview > :first-child,\s*\.knowledge-personality-name,\s*\.knowledge-personality-meta,\s*\.knowledge-personality-summary,\s*\.knowledge-personality-fields\s*\{[^}]*\}/,
  )?.[0];
  expect(originalRule).toBeDefined();
  expect(originalRule).toContain('min-width: 0;');
  expect(originalRule).toContain('grid-column: 1 / -1;');
  const portraitRule = css.match(
    /(?:^|\n)\.knowledge-personality-portrait:has\(img\),\s*\.knowledge-personality-portrait img\s*\{[^}]*\}/,
  )?.[0];
  expect(portraitRule).toBeDefined();
  expect(portraitRule).toContain('height: auto;');
  expect(portraitRule).toContain('aspect-ratio: auto;');
});

it('preserves the square contextual image frame for group detail', () => {
  const source = readFileSync(join(process.cwd(), 'src/pages/GroupDetail.tsx'), 'utf8');
  const groupImage = source.match(/<Image\s+src=\{group\.image_url\}[^>]*\/>/)?.[0];
  expect(groupImage).toBeDefined();
  expect(groupImage).toContain('aspect="square"');
  expect(groupImage).toContain('imageRole="thumb"');
  expect(groupImage).not.toContain('aspect={group.image_url');
});
