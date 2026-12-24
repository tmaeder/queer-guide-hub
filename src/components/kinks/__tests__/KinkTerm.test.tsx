import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/components/tags/TagChipHover', () => ({
  TagChipHoverContent: ({ slug }: { slug: string }) => <div>preview:{slug}</div>,
}));

import { KinkTerm } from '@/components/kinks/KinkTerm';

describe('KinkTerm', () => {
  it('links to the glossary tag and does not mount the preview until hovered', () => {
    render(
      <MemoryRouter>
        <KinkTerm tagSlug="rope-bunny">Rope bunny</KinkTerm>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Rope bunny' })).toHaveAttribute(
      'href',
      '/tags/rope-bunny',
    );
    expect(screen.queryByText('preview:rope-bunny')).toBeNull();
  });

  it('falls back to a plain term when there is no tag', () => {
    render(<KinkTerm description="Likes to lead.">Dominant</KinkTerm>);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Dominant')).toBeInTheDocument();
  });
});
