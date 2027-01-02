import { describe, expect, it } from 'vitest';
import {
  articleByTerm,
  termsByArticle,
  knowledgeFormat,
  knowledgeRedirect,
  includeKnowledgeSitemapEntry,
} from './indexPolicy';
import { placeTagRedirect } from '../placeTagRedirects';
import { termIntros } from './termIntros';
import { placeTagEdgeLocation } from '../../../functions/_lib/placeTagRedirect';
describe('Knowledge term destinations', () => {
  it('serves restored articles directly in browser, edge and sitemap', () => {
    for (const slug of [
      'festival',
      'conference',
      'workshop',
      'student',
      'model',
      'science',
      'doppelkopf',
      'villa',
      'strawberry',
      'martial-arts',
      'married',
      'triathlon',
      'engaged',
      'hedonistic',
      'staff',
      'guitarist',
    ]) {
      expect(knowledgeRedirect(slug)).toBeNull();
      expect(placeTagEdgeLocation('/tags/' + slug, 'de', 'en', '')).toBeNull();
      expect(includeKnowledgeSitemapEntry(slug)).toBe(true);
    }
  });
  it('keeps each grouped term addressable at its original individual route', () => {
    expect(articleByTerm.size).toBe(301);
    expect([...termsByArticle.values()].flat()).toHaveLength(301);
    expect(termsByArticle.size).toBe(89);
    for (const [term, article] of articleByTerm) {
      expect(knowledgeFormat(term)).toBe('hidden');
      expect(knowledgeRedirect(article)).toBeNull();
      expect(termIntros[article]?.length).toBeGreaterThan(50);
      expect(knowledgeRedirect(term, '?ref=abc&term=invalid')).toBeNull();
      expect(includeKnowledgeSitemapEntry(term)).toBe(true);
      const existingPlace = placeTagRedirect(term);
      expect(placeTagEdgeLocation('/tags/' + term, 'de', 'en', '?ref=abc&term=invalid')).toBe(
        existingPlace ? '/de' + existingPlace + '?ref=abc&term=invalid' : null,
      );
    }
  });
  it('keeps different concepts distinct and never follows arbitrary destinations', () => {
    for (const s of ['hiv', 'aids', 'coming-out', 'outing', 'constructor', '__proto__'])
      expect(knowledgeRedirect(s)).toBeNull();
    expect(knowledgeRedirect('spider')).toBe('/search?q=spider');
    expect(includeKnowledgeSitemapEntry('spider')).toBe(false);
    expect(includeKnowledgeSitemapEntry('1cp-lsd')).toBe(true);
    expect(knowledgeFormat('1cp-lsd')).toBe('reference');
    expect(knowledgeFormat('rope-top')).toBe('hidden');
    expect(knowledgeFormat('chaos-top')).toBe('glossary');
  });
});
