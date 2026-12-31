import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('@/lib/motion', () => ({ useMotionTokens: () => ({ reduced: motion.reduced }) }));

import { AnimatedSticker } from '../AnimatedSticker';

describe('AnimatedSticker', () => {
  it('stacks paper, base and moving parts', () => {
    const { container } = render(
      <AnimatedSticker src="/stickers/kink/flogger.webp" label="Flogger" fresh={false} />,
    );
    expect(screen.getByRole('img', { name: 'Flogger' })).toBeInTheDocument();
    const srcs = [...container.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs).toContain('/stickers/kink/flogger/paper.webp');
    expect(srcs).toContain('/stickers/kink/flogger/base.webp');
    expect(container.querySelector('[data-move]')).not.toBeNull();
  });

  it('stays still for reduced motion', () => {
    motion.reduced = true;
    render(<AnimatedSticker src="/stickers/kink/collar.webp" label="Collar" fresh />);
    expect(screen.getByRole('img', { name: 'Collar' })).toHaveAttribute(
      'src',
      '/stickers/kink/collar.webp',
    );
    motion.reduced = false;
  });
});
