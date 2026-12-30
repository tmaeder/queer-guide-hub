import { memo, StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  BreadcrumbProvider,
  useBreadcrumbs,
  useBreadcrumbState,
  type BreadcrumbItem,
} from '../BreadcrumbContext';

function Reader() {
  const items = useBreadcrumbState();
  return (
    <nav>{items ? items.map((item, i) => <span key={i}>{item.label}</span>) : 'fallback'}</nav>
  );
}
function Publisher({ items }: { items?: BreadcrumbItem[] | null }) {
  useBreadcrumbs(items);
  return null;
}

describe('breadcrumb contexts', () => {
  it('publishes to readers without rerendering the publishing page', () => {
    const rendered = vi.fn();
    const Page = memo(function Page() {
      rendered();
      useBreadcrumbs([{ label: 'History', href: '/history' }]);
      return <main>page</main>;
    });
    render(
      <BreadcrumbProvider>
        <Page />
        <Reader />
      </BreadcrumbProvider>,
    );
    expect(screen.getByRole('navigation')).toHaveTextContent('History');
    expect(rendered).toHaveBeenCalledOnce();
  });

  it('updates labels and hrefs and clears the trail on publisher unmount', () => {
    function App({ label, href, show = true }: { label: string; href: string; show?: boolean }) {
      return (
        <BreadcrumbProvider>
          {show && <Publisher items={[{ label, href }]} />}
          <Trail />
        </BreadcrumbProvider>
      );
    }
    function Trail() {
      const items = useBreadcrumbState();
      return <nav>{items ? <a href={items[0].href}>{items[0].label}</a> : 'fallback'}</nav>;
    }
    const { rerender } = render(<App label="First" href="/first" />);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/first');
    rerender(<App label="Second" href="/first" />);
    expect(screen.getByRole('link')).toHaveTextContent('Second');
    rerender(<App label="Second" href="/second" />);
    expect(screen.getByRole('link')).toHaveAttribute('href', '/second');
    rerender(<App label="Second" href="/second" show={false} />);
    expect(screen.getByRole('navigation')).toHaveTextContent('fallback');
  });

  it.each([null, undefined])('defers to the route fallback for %s', (items) => {
    render(
      <BreadcrumbProvider>
        <Publisher items={items} />
        <Reader />
      </BreadcrumbProvider>,
    );
    expect(screen.getByRole('navigation')).toHaveTextContent('fallback');
  });

  it('is safe without a provider', () => {
    render(
      <>
        <Publisher items={[{ label: 'Ignored' }]} />
        <Reader />
      </>,
    );
    expect(screen.getByRole('navigation')).toHaveTextContent('fallback');
  });

  it('retains the published trail through StrictMode effect replay', () => {
    render(
      <StrictMode>
        <BreadcrumbProvider>
          <Publisher items={[{ label: 'History' }]} />
          <Reader />
        </BreadcrumbProvider>
      </StrictMode>,
    );
    expect(screen.getByRole('navigation')).toHaveTextContent('History');
  });
});
