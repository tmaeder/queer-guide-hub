/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RouteStrip, type RouteStation } from '@/components/transit/RouteStrip';
import { PAGE_BLEED, STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';

const STATIONS: RouteStation[] = [
  { id: 'what-are-cookies', title: 'What Are Cookies', depth: 1 },
  { id: 'types', title: 'Types of Cookies', depth: 1 },
  { id: 'essential', title: 'Essential Cookies', depth: 2 },
  { id: 'preference', title: 'Preference Cookies', depth: 2 },
  { id: 'managing-cookies', title: 'Managing Cookies', depth: 1 },
];

describe('RouteStrip', () => {
  it('renders every station as a fragment anchor, not a button', () => {
    render(<RouteStrip stations={STATIONS} activeId="types" />);
    // The old TOC used <button> + scrollIntoView and never wrote a hash, so no
    // section of any policy was linkable. Anchors are the whole point.
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(STATIONS.length);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '#what-are-cookies',
      '#types',
      '#essential',
      '#preference',
      '#managing-cookies',
    ]);
  });

  it('numbers only depth-1 stations, so the rail agrees with the prose counter', () => {
    // `.qg-cms-body--legal h2` increments a CSS counter that skips <h3>. If the
    // rail numbered sub-stations too, the sidebar would say "section 5" while
    // the heading beside it said "3".
    render(<RouteStrip stations={STATIONS} activeId="types" />);
    const links = screen.getAllByRole('link');
    expect(within(links[0]).getByText('1')).toBeInTheDocument();
    expect(within(links[1]).getByText('2')).toBeInTheDocument();
    expect(links[2].textContent).toBe('Essential Cookies');
    expect(links[3].textContent).toBe('Preference Cookies');
    expect(within(links[4]).getByText('3')).toBeInTheDocument();
  });

  it('indents sub-stations', () => {
    render(<RouteStrip stations={STATIONS} activeId="types" />);
    const sub = screen.getByRole('link', { name: /Essential Cookies/ });
    expect(sub.innerHTML).toContain('ml-4');
  });

  it('marks the active station and only the active station', () => {
    render(<RouteStrip stations={STATIONS} activeId="types" />);
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current'));
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('href', '#types');
  });

  it('draws the line in the track colour, and in ink when there is no track', () => {
    const { container: green } = render(
      <RouteStrip stations={STATIONS} activeId="types" track="green" />,
    );
    expect(green.innerHTML).toContain('bg-track-green');

    // Accessibility runs monochrome on purpose — a page about not depending on
    // colour must not use colour as its only identity.
    const { container: ink } = render(<RouteStrip stations={STATIONS} activeId="types" />);
    expect(ink.innerHTML).not.toContain('bg-track-');
    expect(ink.innerHTML).toContain('bg-foreground');
  });

  it('defaults a station with no depth to a full stop', () => {
    render(<RouteStrip stations={[{ id: 'a', title: 'Alpha' }]} activeId="a" />);
    expect(within(screen.getByRole('link')).getByText('1')).toBeInTheDocument();
  });

  it('renders the horizontal bar as a sticky band inside the page gutter', () => {
    const { container } = render(
      <RouteStrip stations={STATIONS} activeId="types" orientation="horizontal" />,
    );
    const nav = container.querySelector('nav')!;
    for (const cls of ['sticky', 'border-b', 'border-border-hairline']) {
      expect(nav.className).toContain(cls);
    }
    // Sourced from PageContainer rather than restated, so it keeps meaning if
    // the header offset is re-tuned.
    for (const cls of STICKY_UNDER_HEADER.split(/\s+/)) {
      expect(nav.className).toContain(cls);
    }
    // No bleed: the strip keeps the same side spacing as the cards around it.
    for (const cls of PAGE_BLEED.split(/\s+/)) {
      expect(nav.className).not.toContain(cls);
    }
  });

  it('names the nav landmark', () => {
    render(<RouteStrip stations={STATIONS} activeId="types" label="Sections of this policy" />);
    expect(screen.getByRole('navigation', { name: 'Sections of this policy' })).toBeInTheDocument();
  });

  it('uses instant scrolling when the reader prefers reduced motion', () => {
    const target = document.createElement('section');
    target.id = 'types';
    target.scrollIntoView = vi.fn();
    document.body.appendChild(target);
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);

    render(<RouteStrip stations={STATIONS} activeId="what-are-cookies" />);
    fireEvent.click(screen.getByRole('link', { name: /Types of Cookies/ }));

    expect(target.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'start',
    });
    target.remove();
    window.history.replaceState(window.history.state, '', window.location.pathname);
  });
});

describe('RouteStrip contents menu', () => {
  const stations = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: `Section ${id}` }));
  it('offers the complete contents list on a horizontal strip with 4+ stations', () => {
    render(<RouteStrip stations={stations} activeId="a" orientation="horizontal" />);
    expect(screen.getByRole('button', { name: /contents/i })).toBeInTheDocument();
  });
  it('does not add the menu to a short strip', () => {
    render(<RouteStrip stations={stations.slice(0, 3)} activeId="a" orientation="horizontal" />);
    expect(screen.queryByRole('button', { name: /contents/i })).toBeNull();
  });
});

describe('Reading navigator', () => {
  it('keeps nested sections reachable through Contents even on a short article', async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    render(
      <>
        <RouteStrip
          stations={STATIONS.slice(0, 3)}
          activeId="types"
          orientation="horizontal"
          appearance="reading"
          onNavigate={onNavigate}
        />
        <section id="essential">
          <a href="#detail">First link in selected chapter</a>
        </section>
      </>,
    );
    expect(screen.queryByRole('link', { name: 'Essential Cookies' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /contents/i }));
    const nested = await screen.findByRole('link', { name: 'Essential Cookies' });
    expect(nested).toHaveAttribute('href', '#essential');
    await user.click(nested);
    expect(onNavigate).toHaveBeenCalledWith('essential');
    expect(window.location.hash).toBe('#essential');
    await waitFor(() => expect(document.getElementById('essential')).toHaveFocus());
    await user.tab();
    expect(screen.getByRole('link', { name: 'First link in selected chapter' })).toHaveFocus();
    expect(document.getElementById('essential')).not.toHaveAttribute('tabindex');
    window.history.replaceState(window.history.state, '', window.location.pathname);
  });

  it('returns focus to Contents when dismissed with Escape', async () => {
    const user = userEvent.setup();
    render(
      <RouteStrip
        stations={STATIONS}
        activeId="types"
        orientation="horizontal"
        appearance="reading"
      />,
    );
    const trigger = screen.getByRole('button', { name: /contents/i });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
