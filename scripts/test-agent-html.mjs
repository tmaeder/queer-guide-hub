import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { JSDOM } from 'jsdom';

const shell =
  '<!doctype html><html><head><title>Generic</title><meta name="description" content="Generic"></head><body><div id="root"></div><noscript>Generic fallback</noscript></body></html>';
const bundle = await build({
  stdin: {
    contents: `import {onRequest} from './functions/_middleware.ts';export default {fetch(request,env,ctx){return onRequest({request,env,next:()=>env.ASSETS.fetch(request),waitUntil:ctx.waitUntil.bind(ctx)});}}`,
    resolveDir: process.cwd(),
    sourcefile: 'agent-html-fixture.ts',
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'neutral',
  // 'neutral' has no default main fields, so a dependency that ships only
  // "main"/"module" (e.g. @fragaria/address-formatter, used by the venue
  // crawler page) would not resolve. Wrangler's own Pages build does resolve it.
  mainFields: ['module', 'main'],
  target: 'es2022',
});
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: 'agent-html',
        modules: true,
        script: bundle.outputFiles[0].text,
        compatibilityDate: '2026-01-01',
        bindings: {
          SUPABASE_URL: 'https://fixture.supabase.co',
          SUPABASE_ANON_KEY: 'fixture-public',
        },
        serviceBindings: {
          ASSETS: () => new Response(shell, { headers: { 'Content-Type': 'text/html' } }),
        },
        outboundService: (request) => {
          const path = new URL(request.url).pathname;
          if (path === '/rest/v1/news_sources')
            return Response.json([
              {
                episode_count: 1,
                id: 'podcast-fixture',
                name: 'Public podcast fixture',
                slug: 'agent-fixture',
                description: 'Public episode context and community reporting. '.repeat(15),
              },
            ]);
          if (path === '/rest/v1/venues')
            return Response.json([
              {
                name: 'Must stay private',
                slug: 'gated-fixture',
                safety_gated: true,
              },
            ]);
          return Response.json([]);
        },
      },
    ],
  }),
);
try {
  for (const path of ['/', '/organizations', '/tags/interactions', '/mcp', '/cli', '/docs']) {
    for (const userAgent of ['curl/8', 'Mozilla/5.0', 'Googlebot']) {
      const response = await mf.dispatchFetch('https://queer.guide' + path, {
        headers: { 'User-Agent': userAgent },
      });
      assert.equal(response.status, 200, path);
      const document = new JSDOM(await response.text()).window.document;
      assert.equal(document.querySelectorAll('h1').length, 1, path);
      assert.ok(document.querySelector('main').textContent.length >= 500, path);
      assert.equal(
        document.querySelector('link[rel="canonical"]').href,
        'https://queer.guide' + path,
      );
      const headings = [
        ...document.querySelectorAll('main h1,main h2,main h3,main h4,main h5,main h6'),
      ];
      for (let i = 1; i < headings.length; i++)
        assert.ok(Number(headings[i].tagName[1]) <= Number(headings[i - 1].tagName[1]) + 1);
    }
  }
  for (const userAgent of ['curl/8', 'Mozilla/5.0', 'Googlebot']) {
    const detail = await mf.dispatchFetch('https://queer.guide/podcasts/agent-fixture', {
      headers: { 'User-Agent': userAgent },
    });
    assert.equal(detail.status, 200);
    const detailDocument = new JSDOM(await detail.text()).window.document;
    assert.equal(detailDocument.querySelector('h1').textContent, 'Public podcast fixture');
    assert.ok(detailDocument.querySelector('main').textContent.length > 500);
    const gated = await mf.dispatchFetch('https://queer.guide/venues/gated-fixture', {
      headers: { 'User-Agent': userAgent },
    });
    assert.equal(gated.status, 200);
    assert.doesNotMatch(await gated.text(), /Must stay private/);
  }
  // Hub pages must also populate the raw shell.
  const generic = await mf.dispatchFetch('https://queer.guide/cities', {
    headers: { 'User-Agent': 'curl/8' },
  });
  assert.match(await generic.text(), /<main[\s>]/);
  // Private routes retain an empty root and never receive public introductions.
  const privatePage = await mf.dispatchFetch('https://queer.guide/hub/plans');
  assert.doesNotMatch(await privatePage.text(), /data-prerendered/);
  console.log(
    'Actual workerd HTMLRewriter: substantial main text, one H1, sequential headings, canonical URLs for humans/bots; private routes preserved.',
  );
} finally {
  await mf.dispose();
}
