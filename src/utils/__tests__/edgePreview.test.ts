import { afterEach, describe, expect, it, vi } from 'vitest';
import { releaseEdgePreview, takeEdgePreview } from '../edgePreview';

function mountRoot(inner: string): HTMLElement {
  document.body.innerHTML = `<div id="root">${inner}</div>`;
  return document.getElementById('root')!;
}

const ARTICLE = `<main data-prerendered="bot-ua"><article><h1>Berlin</h1><p>Intro</p><section><ul><li><a href="/x">x</a></li></ul></section></article></main>`;

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('takeEdgePreview', () => {
  it('moves a qualifying body out of #root and hides it from assistive technology', () => {
    const root = mountRoot(ARTICLE);
    const preview = takeEdgePreview(root);
    expect(preview).not.toBeNull();
    expect(root.querySelector('main')).toBeNull();
    expect(preview!.parentElement).toBe(document.body);
    expect(preview!.hasAttribute('data-edge-preview')).toBe(true);
    expect(preview!.hasAttribute('data-prerendered')).toBe(false);
    expect(preview!.getAttribute('aria-hidden')).toBe('true');
    expect(preview!.hasAttribute('inert')).toBe(true);
  });

  it('leaves the gated-page stub alone: it has no article heading', () => {
    const root = mountRoot(
      '<main data-prerendered="bot-ua"><p>This content is only available to signed-in members.</p></main>',
    );
    expect(takeEdgePreview(root)).toBeNull();
    expect(root.querySelector('main')).not.toBeNull();
  });

  it('ignores the crawler link block and an empty root', () => {
    expect(
      takeEdgePreview(mountRoot('<nav data-prerendered="hub-links"><a href="/a">a</a></nav>')),
    ).toBeNull();
    expect(takeEdgePreview(mountRoot(''))).toBeNull();
  });
});

describe('releaseEdgePreview', () => {
  it('removes the preview once the route renders its own heading', async () => {
    const root = mountRoot(ARTICLE);
    const preview = takeEdgePreview(root)!;
    releaseEdgePreview(preview, root);
    root.innerHTML = '<header>shell</header><div data-route-loading></div>';
    await Promise.resolve();
    expect(preview.isConnected).toBe(true);
    root.innerHTML = '<header>shell</header><main><h1>Berlin</h1></main>';
    await vi.waitFor(() => expect(preview.isConnected).toBe(false));
  });

  it('removes the preview after the timeout when the route has no heading', () => {
    vi.useFakeTimers();
    const root = mountRoot(ARTICLE);
    const preview = takeEdgePreview(root)!;
    releaseEdgePreview(preview, root, 1000);
    vi.advanceTimersByTime(999);
    expect(preview.isConnected).toBe(true);
    vi.advanceTimersByTime(1);
    expect(preview.isConnected).toBe(false);
  });

  it('removes the preview as soon as the reader interacts', () => {
    const root = mountRoot(ARTICLE);
    const preview = takeEdgePreview(root)!;
    releaseEdgePreview(preview, root, 60_000);
    window.dispatchEvent(new Event('pointerdown'));
    expect(preview.isConnected).toBe(false);
  });
});
