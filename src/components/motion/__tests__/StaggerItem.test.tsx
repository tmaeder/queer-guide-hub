import type { ComponentProps, ElementType } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
vi.mock('motion/react', () => ({
  motion: new Proxy(
    {},
    {
      get:
        (_t, tag: string) =>
        ({ children, className }: ComponentProps<'button'>) => {
          const Tag = tag as ElementType;
          return <Tag className={className}>{children}</Tag>;
        },
    },
  ),
}));
import { StaggerItem } from '../StaggerItem';
describe('StaggerItem', () => {
  it('should render children', () => {
    render(
      <StaggerItem>
        <span>Item</span>
      </StaggerItem>,
    );
    expect(screen.getByText('Item')).toBeInTheDocument();
  });
  it('should render as li', () => {
    const { container } = render(<StaggerItem as="li">List item</StaggerItem>);
    expect(container.querySelector('li')).not.toBeNull();
  });
});
