/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { DeferredSection } from '../DeferredSection';

const realIO = globalThis.IntersectionObserver;

afterEach(() => {
  if (realIO) globalThis.IntersectionObserver = realIO;
  else delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
});

describe('DeferredSection', () => {
  it('mounts children immediately when IntersectionObserver is unavailable', () => {
    delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
    render(
      <DeferredSection fallback={<div data-testid="skeleton" />}>
        <div data-testid="content" />
      </DeferredSection>,
    );
    expect(screen.getByTestId('content')).toBeTruthy();
    expect(screen.queryByTestId('skeleton')).toBeNull();
  });

  it('keeps the map idle during unrelated input and reveals it on scroll', () => {
    delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
    render(
      <DeferredSection afterInteraction fallback={<div data-testid="skeleton" />}>
        <div data-testid="content" />
      </DeferredSection>,
    );
    expect(screen.queryByTestId('content')).toBeNull();
    fireEvent.pointerMove(window);
    fireEvent.pointerDown(window);
    fireEvent.keyDown(window, { key: 'b' });
    const { getByRole } = render(
      <div role="dialog">
        <input aria-label="Search" />
      </div>,
    );
    fireEvent.keyDown(getByRole('textbox'), { key: 'Tab' });
    expect(screen.queryByTestId('content')).toBeNull();
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(screen.getByTestId('content')).toBeTruthy();
  });

  it('allows direct interaction with an already visible map placeholder', () => {
    delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
    render(
      <DeferredSection afterInteraction fallback={<span>Placeholder</span>}>
        <span>Map</span>
      </DeferredSection>,
    );
    fireEvent.pointerEnter(screen.getByText('Placeholder').parentElement!);
    expect(screen.getByText('Map')).toBeVisible();
  });

  it('defers children until intersection, then mounts and disconnects', () => {
    let callback: IntersectionObserverCallback | null = null;
    const disconnectSpy = vi.fn();
    class MockIO {
      constructor(cb: IntersectionObserverCallback) {
        callback = cb;
      }
      observe = vi.fn();
      disconnect = disconnectSpy;
      unobserve = vi.fn();
      takeRecords = () => [];
    }
    globalThis.IntersectionObserver = MockIO as unknown as typeof IntersectionObserver;

    render(
      <DeferredSection fallback={<div data-testid="skeleton" />}>
        <div data-testid="content" />
      </DeferredSection>,
    );
    expect(screen.queryByTestId('content')).toBeNull();
    expect(screen.getByTestId('skeleton')).toBeTruthy();

    act(() => {
      callback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(screen.getByTestId('content')).toBeTruthy();
    expect(disconnectSpy).toHaveBeenCalled();
  });
  it('makes deferred links reachable when keyboard navigation starts', () => {
    const disconnect = vi.fn();
    globalThis.IntersectionObserver = class {
      observe() {}
      disconnect = disconnect;
    } as unknown as typeof IntersectionObserver;
    render(
      <DeferredSection fallback={<div data-testid="placeholder" />}>
        <a href="/cities">Browse cities</a>
      </DeferredSection>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(screen.getByRole('link', { name: 'Browse cities' })).toBeVisible();
    expect(disconnect).toHaveBeenCalled();
  });
});
