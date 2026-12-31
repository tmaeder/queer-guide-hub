/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expectNoNestedInteractive } from '@/test/test-utils';
import { PersonPhoto, PersonTile } from '../PersonTile';

function renderTile(
  layout: 'photo' | 'row',
  extra: Partial<Parameters<typeof PersonTile>[0]> = {},
) {
  return render(
    <MemoryRouter>
      <ul>
        <PersonTile
          layout={layout}
          name="Sam"
          href="/user/u1"
          meta="30-34 · Vers"
          media={<PersonPhoto name="Sam" />}
          corner={<button type="button">Act</button>}
          {...extra}
        >
          <a href="https://example.com">Website</a>
        </PersonTile>
      </ul>
    </MemoryRouter>,
  );
}

describe('PersonTile', () => {
  it('lets the grid measure the intrinsic height before stretching photo cards', () => {
    renderTile('photo');
    const tile = screen.getByRole('listitem');
    expect(tile).not.toHaveClass('h-full');
    expect(tile.firstElementChild).not.toHaveClass('h-full');
  });

  it.each(['photo', 'row'] as const)(
    '%s: one card link, with the corner action and child links outside it',
    (layout) => {
      const { container } = renderTile(layout);
      expectNoNestedInteractive(container);
      expect(screen.getByRole('link', { name: 'Sam' })).toHaveAttribute('href', '/user/u1');
      expect(screen.getByRole('button', { name: 'Act' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Website' })).toBeInTheDocument();
      expect(screen.getByText('30-34 · Vers')).toBeInTheDocument();
    },
  );

  it('names the directory card as a heading, the dense photo tile as text', () => {
    const { unmount } = renderTile('row');
    expect(screen.getByRole('heading', { name: 'Sam' })).toBeInTheDocument();
    unmount();
    renderTile('photo');
    expect(screen.queryByRole('heading', { name: 'Sam' })).not.toBeInTheDocument();
  });

  it('says "active now" in text, not only as a dot', () => {
    renderTile('photo', { active: true });
    expect(screen.getByText('Active now')).toBeInTheDocument();
  });

  it('shows the photo badge and an initial when there is no photo', () => {
    render(<PersonPhoto name="sam" badge="Hanky match" />);
    expect(screen.getByText('S')).toBeInTheDocument();
    expect(screen.getByText('Hanky match')).toBeInTheDocument();
  });
});
