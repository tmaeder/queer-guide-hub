/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import {
  PageEntityProvider,
  usePageEntity,
  usePublishPageEntity,
  type PageEntity,
} from '../PageEntityContext';

const VENUE: PageEntity = {
  contentType: 'venues',
  contentId: 'venue-1',
  contentName: 'Berghain',
};
const EVENT: PageEntity = {
  contentType: 'events',
  contentId: 'event-2',
  contentName: 'CSD',
};

/** Stands in for the contribute dialog: global chrome reading the context. */
function Reader() {
  const entity = usePageEntity();
  return <div data-testid="reader">{entity ? `${entity.contentType}:${entity.contentId}` : 'NONE'}</div>;
}

/** Stands in for a detail page publishing what it is about. */
function Publisher({ entity }: { entity: PageEntity | null }) {
  usePublishPageEntity(entity);
  return null;
}

describe('PageEntityContext', () => {
  it('a page publishes and the global reader sees it', () => {
    render(
      <PageEntityProvider>
        <Publisher entity={VENUE} />
        <Reader />
      </PageEntityProvider>,
    );
    expect(screen.getByTestId('reader').textContent).toBe('venues:venue-1');
  });

  it('reads null when the page is about no single row', () => {
    render(
      <PageEntityProvider>
        <Publisher entity={null} />
        <Reader />
      </PageEntityProvider>,
    );
    // Listings, hubs and static pages are the common case, so null is a
    // normal answer. The correction form degrades to a URL-only report.
    expect(screen.getByTestId('reader').textContent).toBe('NONE');
  });

  it('CLEARS on unmount so the next route cannot inherit a stale entity', () => {
    function Harness() {
      const [mounted, setMounted] = useState(true);
      return (
        <PageEntityProvider>
          {mounted && <Publisher entity={VENUE} />}
          <Reader />
          <button type="button" onClick={() => setMounted(false)}>
            leave
          </button>
        </PageEntityProvider>
      );
    }

    render(<Harness />);
    expect(screen.getByTestId('reader').textContent).toBe('venues:venue-1');

    screen.getByRole('button', { name: 'leave' }).click();

    /**
     * This is the assertion that matters most in the file.
     *
     * A stale value here does not look like a bug — it attaches a correction
     * to the PREVIOUS page's venue, producing a report that is internally
     * consistent and completely wrong, which whoever reviews it has no way to
     * detect. Breadcrumbs clearing late are cosmetic; this is not.
     */
    expect(screen.getByTestId('reader').textContent).toBe('NONE');
  });

  it('replaces the entity when navigating between two detail pages', () => {
    function Harness() {
      const [entity, setEntity] = useState<PageEntity>(VENUE);
      return (
        <PageEntityProvider>
          <Publisher entity={entity} />
          <Reader />
          <button type="button" onClick={() => setEntity(EVENT)}>
            navigate
          </button>
        </PageEntityProvider>
      );
    }

    render(<Harness />);
    expect(screen.getByTestId('reader').textContent).toBe('venues:venue-1');
    screen.getByRole('button', { name: 'navigate' }).click();
    expect(screen.getByTestId('reader').textContent).toBe('events:event-2');
  });

  it('is a no-op outside a provider instead of throwing', () => {
    // So a detail page can publish unconditionally without knowing how it is
    // mounted — including in unit tests that render it bare.
    expect(() =>
      render(
        <>
          <Publisher entity={VENUE} />
          <Reader />
        </>,
      ),
    ).not.toThrow();
    expect(screen.getByTestId('reader').textContent).toBe('NONE');
  });
});
