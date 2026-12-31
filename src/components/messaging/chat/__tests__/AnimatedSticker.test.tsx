import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('@/lib/motion', () => ({ useMotionTokens: () => ({ reduced: motion.reduced }) }));

import { AnimatedSticker } from '../AnimatedSticker';

describe('AnimatedSticker', () => {
  it('shows the sticker with its name', () => {
    render(<AnimatedSticker src="/stickers/flags/rainbow-pride.webp" label="Rainbow" fresh />);
    expect(screen.getByRole('img', { name: 'Rainbow' })).toHaveAttribute(
      'src',
      '/stickers/flags/rainbow-pride.webp',
    );
  });

  it('stays still for reduced motion', () => {
    motion.reduced = true;
    render(<AnimatedSticker src="/stickers/kink/collar.webp" label="Collar" fresh />);
    const img = screen.getByRole('img', { name: 'Collar' });
    expect(img.getAttribute('style') ?? '').not.toContain('opacity: 0');
    expect(img.style.cursor).toBe('');
    motion.reduced = false;
  });
});
