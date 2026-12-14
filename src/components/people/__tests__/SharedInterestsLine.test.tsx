/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: string | Record<string, unknown>) =>
      typeof d === 'object'
        ? String(d.defaultValue).replace(/\{\{(\w+)\}\}/g, (_, v) => String(d[v]))
        : (d ?? k),
  }),
}));

import { SharedInterestsLine } from '../SharedInterestsLine';

describe('SharedInterestsLine', () => {
  it('names up to three shared interests and counts the rest', () => {
    render(<SharedInterestsLine shared={{ names: ['Roller Derby', 'Ballroom'], total: 4 }} />);
    expect(screen.getByText(/You share:/)).toBeInTheDocument();
    expect(screen.getByText(/Roller Derby, Ballroom \+2/)).toBeInTheDocument();
  });

  it('has no "+N" when every shared interest is named', () => {
    render(<SharedInterestsLine shared={{ names: ['Hiking'], total: 1 }} />);
    expect(screen.queryByText(/\+/)).toBeNull();
  });

  it('renders nothing when nothing is shared or the member is hidden', () => {
    const { container, rerender } = render(<SharedInterestsLine shared={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<SharedInterestsLine shared={{ names: [], total: 0 }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
