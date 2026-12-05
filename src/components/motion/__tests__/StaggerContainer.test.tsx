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
import { StaggerContainer } from '../StaggerContainer';

beforeEach(() => {
  state.reduced = false;
});
describe('StaggerContainer', () => {
  it('renders children', () => {
    render(
      <StaggerContainer>
        <span>First</span>
        <span>Second</span>
      </StaggerContainer>,
    );
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });
  it('caps a long list’s stagger budget', () => {
    render(
      <StaggerContainer step={0.1}>
        {Array.from({ length: 20 }, (_, index) => (
          <span key={index}>{index}</span>
        ))}
      </StaggerContainer>,
    );
    const variants = state.props.variants as {
      visible: { transition: { staggerChildren: number } };
    };
    expect(variants.visible.transition.staggerChildren * 19).toBeLessThanOrEqual(0.2);
  });
  it('skips all stagger delays when motion is reduced', () => {
    state.reduced = true;
    render(
      <StaggerContainer step={1} delayChildren={2}>
        <span>Ready</span>
      </StaggerContainer>,
    );
    expect(state.props.initial).toBe(false);
    expect(state.props.animate).toBe('visible');
    const variants = state.props.variants as {
      visible: { transition: { staggerChildren: number; delayChildren: number } };
    };
    expect(variants.visible.transition).toMatchObject({ staggerChildren: 0, delayChildren: 0 });
  });
});
