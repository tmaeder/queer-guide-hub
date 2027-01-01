import fs from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  HELD_KNOWLEDGE_COVERS,
  STALE_KNOWLEDGE_COVERS,
} from '../../src/config/heldKnowledgeCovers';
import { onRequest } from '../_middleware';

it('blocks held covers before a stale asset can be served and passes through active photos', async () => {
  const { exclude } = JSON.parse(fs.readFileSync('public/_routes.json', 'utf8')) as {
    exclude: string[];
  };
  const next = vi.fn(
    async () => new Response('photo', { headers: { 'Content-Type': 'image/webp' } }),
  );
  const fetchCover = (slug: string, query: string) => {
    const path = '/images/knowledge/articles/' + slug + '.webp';
    expect(
      exclude.some((rule) =>
        rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule,
      ),
    ).toBe(false);
    const request = new Request('https://queer.guide' + path + query);
    return onRequest({ request, env: {}, next } as unknown as Parameters<typeof onRequest>[0]);
  };
  expect(new Set(STALE_KNOWLEDGE_COVERS).size).toBe(60);
  for (const slug of [...HELD_KNOWLEDGE_COVERS, ...STALE_KNOWLEDGE_COVERS]) {
    for (const query of ['', '?v=2']) {
      expect((await fetchCover(slug, query)).status).toBe(404);
    }
  }
  expect(next).not.toHaveBeenCalled();
  expect(await (await fetchCover('board-member-5cf35f4c2d', '?v=2')).text()).toBe('photo');
  expect(await (await fetchCover('bi-visibility-day', '?v=2')).text()).toBe('photo');
});
