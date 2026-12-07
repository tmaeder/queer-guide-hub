import { describe, it, expect } from 'vitest';
import {
  buildCfImageUrl,
  buildCfSrcSet,
  initCloudflareOptimizations,
} from '../cloudflareOptimizations';
import { toR2ImageUrl } from '../imageHost';

const SUPA_OBJECT =
  'https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/public/marketplace-images/9f/img.png';

describe('buildCfImageUrl', () => {
  it('wraps img.queer.guide assets through CF resizing', () => {
    const out = buildCfImageUrl('https://img.queer.guide/abc.jpg', { width: 600 });
    expect(out).toContain('img.queer.guide/cdn-cgi/image/');
    expect(out).toContain('width=600');
    expect(out).toContain('format=auto');
    expect(out).toContain('/https://img.queer.guide/abc.jpg');
  });

  it('resizes the R2 copy of Supabase Storage objects, never the storage host', () => {
    const out = buildCfImageUrl(SUPA_OBJECT, { width: 800 });
    expect(out).toBe(
      `https://img.queer.guide/resize/width=800,quality=80,format=auto${new URL(toR2ImageUrl(SUPA_OBJECT)).pathname}`,
    );
    expect(buildCfImageUrl(toR2ImageUrl(SUPA_OBJECT), { width: 800 })).toBe(out);
    expect(out).not.toContain('supabase.co');
  });

  it('resizes the R2 copy of merchant-CDN images (CF never fetches the merchant)', () => {
    const src = 'https://cdn.shopify.com/s/files/1/img.jpg';
    const out = buildCfImageUrl(src, { width: 800 });
    expect(out).toContain(`/${toR2ImageUrl(src)}`);
    expect(out).not.toContain('shopify');
    expect(out).toContain('?source_format=webp-v2');
    expect(toR2ImageUrl(src)).not.toContain('source_format');
  });

  it('isolates Pexels resizing from cached AVIF sources without changing mirror ownership keys', () => {
    const source = 'https://images.pexels.com/photos/901677/pexels-photo-901677.jpeg?auto=compress';
    const alias = toR2ImageUrl(source);
    const transformed = buildCfImageUrl(alias, { width: 800 });
    expect(transformed).toContain(`${alias}?source_format=webp-v3`);
    expect(transformed).toContain('width=800');
    expect(toR2ImageUrl(source)).toBe(alias);
  });

  it('checks existence before serving cached user-uploaded images', () => {
    const source =
      'https://img.queer.guide/cms-media-12345678-1234-1234-1234-123456789abc-random/abcdef.webp';
    expect(buildCfImageUrl(source, { width: 320 })).toBe(
      'https://img.queer.guide/resize/width=320,quality=80,format=auto/cms-media-12345678-1234-1234-1234-123456789abc-random/abcdef.webp',
    );
  });

  it('does not wrap an already-revocable resized URL', () => {
    const source =
      'https://img.queer.guide/resize/width=320,format=auto/cms-media-owner/abcdef.webp';
    expect(buildCfImageUrl(source, { width: 800 })).toBe(source);
  });

  it('does not double-wrap an already-resized URL', () => {
    const already = 'https://img.queer.guide/cdn-cgi/image/width=400/https://img.queer.guide/x.jpg';
    expect(buildCfImageUrl(already, { width: 800 })).toBe(already);
  });
});

describe('buildCfSrcSet', () => {
  it('emits a multi-width srcset for Supabase Storage objects', () => {
    const set = buildCfSrcSet(SUPA_OBJECT, [400, 800]);
    expect(set).toBeDefined();
    expect(set).toContain('400w');
    expect(set).toContain('800w');
    expect(set).toContain('img.queer.guide/resize/');
  });

  it('emits an R2-sourced srcset for merchant CDNs', () => {
    const set = buildCfSrcSet('https://cdn.shopify.com/s/files/1/img.jpg');
    expect(set).toContain('img.queer.guide/r/');
    expect(set).not.toContain('shopify');
  });
});

describe('initCloudflareOptimizations', () => {
  it('should add dns-prefetch link to document head', () => {
    initCloudflareOptimizations();
    const link = document.querySelector('link[rel="dns-prefetch"][href="https://supabase.co"]');
    expect(link).not.toBeNull();
  });

  it('should not add duplicate links', () => {
    initCloudflareOptimizations();
    initCloudflareOptimizations();
    const links = document.querySelectorAll('link[rel="dns-prefetch"][href="https://supabase.co"]');
    expect(links).toHaveLength(1);
  });
});

it('never routes private signed images through public image resizing', () => {
  const source =
    'https://img.queer.guide/private/user-photos/12345678-1234-1234-1234-123456789abc?expires=1800000000&signature=test';
  expect(buildCfImageUrl(source, { width: 320 })).toBe(source);
  expect(buildCfSrcSet(source)).toBeUndefined();
});
