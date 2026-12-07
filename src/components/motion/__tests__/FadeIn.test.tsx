import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ElementType, ReactNode } from 'react';

const state = vi.hoisted(() => ({ reduced: false, props: {} as Record<string, unknown> }));
vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => state.reduced }));
vi.mock('motion/react', () => ({
  motion: new Proxy(
    {},
    {
      get: (_target, tag: string) => (props: Record<string, unknown>) => {
        state.props = props;
        const Tag = tag as ElementType;
        return <Tag className={props.className as string}>{props.children as ReactNode}</Tag>;
      },
    },
  ),
}));
import { FadeIn } from '../FadeIn';

beforeEach(() => {
  state.reduced = false;
});
describe('FadeIn', () => {
  it('renders children with the requested semantic element', () => {
    const { container } = render(
      <FadeIn as="section">
        <span>Hello</span>
      </FadeIn>,
    );
    expect(screen.getByText('Hello')).toBeInTheDocument();
    expect(container.querySelector('section')).not.toBeNull();
  });
  it('shows reduced-motion content immediately despite caller delays and durations', () => {
    state.reduced = true;
    render(
      <FadeIn delay={3} duration={2}>
        <span>Ready</span>
      </FadeIn>,
    );
    expect(state.props.initial).toBe(false);
    expect(state.props.animate).toBe('visible');
    expect(state.props.whileInView).toBeUndefined();
    const variants = state.props.variants as {
      visible: {
        opacity: number;
        x: number;
        y: number;
        transition: { duration: number; delay: number };
      };
    };
    expect(variants.visible).toMatchObject({
      opacity: 1,
      x: 0,
      y: 0,
      transition: { duration: 0, delay: 0 },
    });
  });
});
